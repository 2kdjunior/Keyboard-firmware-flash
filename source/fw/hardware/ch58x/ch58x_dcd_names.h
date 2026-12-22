/*
 * Soul CH58x HS (CH58X_USBHS): the full-speed driver (dcd_ch58x.c) is built
 * with its TinyUSB dcd_* functions named ch58x_fs_dcd_*, so the image can
 * hold it next to the high-speed one (dcd_ch58x_hs.c, ch58x_hs_dcd_*).
 * usb_dual.c's dcd_* pass each call on to the controller in use. As
 * fw/src/hardware/ch32v30x/ch32_dcd_names.h does for the CH32V.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#define dcd_init ch58x_fs_dcd_init
#define dcd_int_handler ch58x_fs_dcd_int_handler
#define dcd_int_enable ch58x_fs_dcd_int_enable
#define dcd_int_disable ch58x_fs_dcd_int_disable
#define dcd_set_address ch58x_fs_dcd_set_address
#define dcd_remote_wakeup ch58x_fs_dcd_remote_wakeup
#define dcd_connect ch58x_fs_dcd_connect
#define dcd_disconnect ch58x_fs_dcd_disconnect
#define dcd_sof_enable ch58x_fs_dcd_sof_enable
#define dcd_edpt0_status_complete ch58x_fs_dcd_edpt0_status_complete
#define dcd_edpt_open ch58x_fs_dcd_edpt_open
#define dcd_edpt_close ch58x_fs_dcd_edpt_close
#define dcd_edpt_close_all ch58x_fs_dcd_edpt_close_all
#define dcd_edpt_iso_alloc ch58x_fs_dcd_edpt_iso_alloc
#define dcd_edpt_iso_activate ch58x_fs_dcd_edpt_iso_activate
#define dcd_edpt_xfer ch58x_fs_dcd_edpt_xfer
#define dcd_edpt_stall ch58x_fs_dcd_edpt_stall
#define dcd_edpt_clear_stall ch58x_fs_dcd_edpt_clear_stall
