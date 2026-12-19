/*
 * Both of TinyUSB's WCH device drivers in one image (usb_hs_dcd.c,
 * usb_fs_dcd.c): each is built with its dcd_* functions renamed with
 * CH32_DCD_PREFIX, and usb_dual.c's dcd_* pass each call on to the one
 * whose port is in use (board_usb_rhport).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#define CH32_DCD_CAT2(a, b) a##b
#define CH32_DCD_CAT(a, b) CH32_DCD_CAT2(a, b)
#define CH32_DCD(name) CH32_DCD_CAT(CH32_DCD_PREFIX, name)

#define dcd_init CH32_DCD(init)
#define dcd_int_handler CH32_DCD(int_handler)
#define dcd_int_enable CH32_DCD(int_enable)
#define dcd_int_disable CH32_DCD(int_disable)
#define dcd_set_address CH32_DCD(set_address)
#define dcd_remote_wakeup CH32_DCD(remote_wakeup)
#define dcd_connect CH32_DCD(connect)
#define dcd_disconnect CH32_DCD(disconnect)
#define dcd_sof_enable CH32_DCD(sof_enable)
#define dcd_edpt0_status_complete CH32_DCD(edpt0_status_complete)
#define dcd_edpt_open CH32_DCD(edpt_open)
#define dcd_edpt_close CH32_DCD(edpt_close)
#define dcd_edpt_close_all CH32_DCD(edpt_close_all)
#define dcd_edpt_iso_alloc CH32_DCD(edpt_iso_alloc)
#define dcd_edpt_iso_activate CH32_DCD(edpt_iso_activate)
#define dcd_edpt_xfer CH32_DCD(edpt_xfer)
#define dcd_edpt_xfer_fifo CH32_DCD(edpt_xfer_fifo)
#define dcd_edpt_stall CH32_DCD(edpt_stall)
#define dcd_edpt_clear_stall CH32_DCD(edpt_clear_stall)
#define dcd_get_microframe CH32_DCD(get_microframe)
