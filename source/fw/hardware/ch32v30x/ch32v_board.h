/*
 * What the CH32V30x files share among themselves (src/hardware/ch32v30x).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

// RCC values for Soul's clock set-up (board.c)
#define CH32_PLLMUL_12 (10u << 18)   // CH32V30x_D8C: 1010 = x12
#define CH32_USBPRE_DIV2 (1u << 22)  // USBFS 48 MHz = 96 MHz / 2
#define CH32_ADCPRE_DIV8 (3u << 14)  // ADC 12 MHz = 96 MHz / 8

void ch32_systick_start(void);
uint64_t ch32_cycles64(void);
// The crystal measured at power-up (Hz), 0 = none or not a known value
uint32_t ch32_hse_hz(void);
// Crystal -> high-speed PHY reference: CFGR2 divider code and reference code
bool ch32_usbhs_ref(uint32_t hse, uint32_t *div, uint32_t *ref);
void ch32_watchdog_feed(void);
// QingKe V4 core CSRs (WCH's start-up values), V303 / V305 / V307 only
void ch32_core_setup(void);
// The chip ID's family (0x303, 0x305, 0x307 ...; 0 = unknown)
uint32_t ch32_family(void);
uint8_t board_usb_rhport(void);
