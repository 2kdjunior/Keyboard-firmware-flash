/*
 * TinyUSB's CH32V307 high-speed device driver (portable/wch/
 * dcd_ch32_usbhs.c, MIT), its dcd_* named ch32_hs_dcd_* (ch32_dcd_names.h).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#define CFG_TUD_WCH_USBIP_USBHS 1
#define CH32_DCD_PREFIX ch32_hs_dcd_
#include "ch32_dcd_names.h"
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wunused-parameter"
#pragma GCC diagnostic ignored "-Wswitch-default"
#pragma GCC diagnostic ignored "-Wstrict-prototypes"
#pragma GCC diagnostic ignored "-Wsign-compare"
#pragma GCC diagnostic ignored "-Wcast-align"
#include "portable/wch/dcd_ch32_usbhs.c"
#pragma GCC diagnostic pop
