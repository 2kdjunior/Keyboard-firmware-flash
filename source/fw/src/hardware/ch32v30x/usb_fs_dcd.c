/*
 * TinyUSB's WCH full-speed (USBFS / OTG_FS) device driver (portable/wch/
 * dcd_ch32_usbfs.c, MIT; the copy next to this file), its dcd_* named ch32_fs_dcd_* (ch32_dcd_names.h).
 * Built for the CH32V307 with the full-speed controller chosen, in this file
 * only; the rest of the build sees the high-speed one.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#define CFG_TUD_WCH_USBIP_USBFS 1
#define CFG_TUD_MAX_SPEED OPT_MODE_FULL_SPEED
#define CH32_DCD_PREFIX ch32_fs_dcd_
#include "ch32_dcd_names.h"
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wunused-parameter"
#pragma GCC diagnostic ignored "-Wswitch-default"
#pragma GCC diagnostic ignored "-Wstrict-prototypes"
#pragma GCC diagnostic ignored "-Wsign-compare"
#pragma GCC diagnostic ignored "-Wcast-align"
#include "dcd_ch32_usbfs.inc"
#pragma GCC diagnostic pop
