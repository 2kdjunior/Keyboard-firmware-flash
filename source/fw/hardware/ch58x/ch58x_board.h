/*
 * What the CH58x files share among themselves (src/hardware/ch58x).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

// Placed in RAM (copied there at start-up): code that runs while the flash
// controller is busy, so it must not be fetched from flash
#define CH58X_RAM_CODE __attribute__((section(".highcode"), noinline))

// Where the vendor id in the RongYuan flag page sits (written by the stock
// firmware before it enters the boot; kept as it is by Soul)
#define CH58X_RY_DEVID_AT 0x4004u

void ch58x_systick_start(void);
uint64_t ch58x_cycles64(void);
void ch58x_watchdog_feed(void);
// 0x84 CH584, 0x85 CH585, 0 anything else
uint8_t ch58x_chip(void);
// The 32 MHz crystal is running (it clocks the PLL and USB)
bool ch58x_hse_ok(void);
// Flash controller (flash.c): code flash offsets, interrupts off inside
bool ch58x_flash_erase4k(uint32_t addr);
bool ch58x_flash_program(uint32_t addr, const void *data, uint32_t len);
// Restart into the RongYuan boot: flag page written, then a reset. Returns
// false (and does not reset) when the flag could not be written.
bool ch58x_enter_ry_boot(void);
void ch58x_reset(void) __attribute__((noreturn));

// Safety net (rescue.c): a start that never gets set up by a PC counts as
// failed (R8_GLOB_RESET_KEEP); after CH58X_MAX_FAILED in a row, or on a fault,
// the keyboard goes to RongYuan's boot by itself. The 8-bit watchdog resets a
// hang (131072 / F_CPU per count: about 0.54 s at 62.4 MHz).
#define CH58X_MAX_FAILED 3u
#define CH58X_KEEP_MAGIC 0xA0u
#define CH58X_NO_MOUNT_MS 5000u
void ch58x_rescue_start(void);
void ch58x_rescue_task(void);
// SysTick interrupt, every CH58X_TICK_CYCLES: feeds the 0.54 s hardware
// watchdog only while the main loop has run in the last CH58X_LOOP_MAX_MS,
// which makes it a ~4 s watchdog for the main loop (a long recalibration
// or finder scan is not cut short) that still catches a hang with
// interrupts off within 0.54 s
#define CH58X_TICK_CYCLES (F_CPU / 10u)
#define CH58X_LOOP_MAX_MS 4000u
void ch58x_rescue_tick(void);
void ch58x_to_boot(void) __attribute__((noreturn));
// dcd_ch58x.c: bus resets seen (a PC is there)
extern volatile uint32_t ch58x_usb_bus_resets;

// Soul CH58x HS (CH58X_USBHS, board.c / usb_dual.c): the controller in use
// (true: high speed, CH585 only), the switch to the other one while Soul
// runs, both off
bool ch58x_usb_hs(void);
void ch58x_usb_set_hs(bool hs);
void ch58x_usb_switch(void);
void ch58x_usb_stop_all(void);
