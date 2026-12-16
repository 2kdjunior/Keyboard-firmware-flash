/*
 * Soul on Bytech "BY" (BeiYing) Hall-effect boards: AULA HERO HE line
 * (372E:103E), FURYCUBE M68HE v2, RK68 HE, IPI / GravaStar K98 Pro. Geehy
 * APM32F405/F407-class chip (STM32F405 register map) with the maker's
 * bootloader 314B:03EC "APM32 HID" below 0x08010000. See docs/BYTECH.md.
 *
 * Flash, as the maker's update file lays it out (the file starts at
 * 0x08008000):
 *   0x08000000-0x08007FFF  BY bootloader (sectors 0-1). Never written.
 *   0x08008000             "KB" + UUID (6 bytes) + VID + PID: the header
 *   0x0800BFF8, 0x0800C000 the same "KB" + UUID tag again (identity block)
 *   0x08010000             the app's vector table (Soul's, sector 4)
 *   ...                    Soul's code, ending before the trailer
 *   ~0x0802FFF1            the trailer: "KB" + UUID once more. The BY
 *                          bootloader does not start an app whose trailer
 *                          tag is wrong (FURYCUBE m68he-v2 fix, an edited
 *                          trailer "didn't leave bootloader mode").
 *   0x08040000-0x0805FFFF  sector 6: Soul's settings (wear leveling), past
 *                          everything the maker's file covers. The stock
 *                          firmware keeps its own settings in an external
 *                          SPI flash (SPI3, CS PA15), so neither touches the
 *                          other.
 *
 * The way back to the maker's updater ("leave"): program the trailer tag's
 * 8 bytes to 0x00 (programming only clears bits, no erase, nothing else is
 * touched) and reset. The bootloader then refuses the app and stays in update
 * mode, where the stock file (or a new Soul file) goes back on with the
 * maker's own tool. This is an inference from the edited-trailer report, not
 * the stock firmware's own 7F AA 55 path, which the public stock excerpt
 * (HERO 68 HE 0x0320) does not contain: that build only knows report 0x11 ->
 * plain reset, with nothing written. Until the leave has been seen working on
 * a board, every BY build is research-only (SOUL_BY_FLAG_OFFER clear).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#define SOUL_BY_HEADER_ADDR 0x08008000u
#define SOUL_BY_APP_ADDR 0x08010000u
// The maker's file never reaches past sector 5
#define SOUL_BY_WINDOW_END 0x08040000u
#define SOUL_BY_TAG_LEN 8

// Info block right after soul_image (build.py and the image wrapper read it)
#define SOUL_BY_INFO_MAGIC "SOULBY01"
#define SOUL_BY_FLAG_OFFER 0x01u  // may be offered to owners (never set yet)
#define SOUL_BY_FLAG_BOARD 0x02u  // a pin map is compiled in
#define SOUL_BY_FLAG_HS_PHY 0x04u // the embedded HS PHY is switched on

typedef struct {
  char magic[8];
  uint32_t flags; // SOUL_BY_FLAG_*
  uint32_t window_end;
} soul_by_info_t;

extern const soul_by_info_t soul_by_info;

// The 0x7F AA 55 "enter update mode" frame of the BY vendor protocol, sent as
// one 64-byte raw HID packet: [0] report ID 0x09, [1..3] 7F AA 55, [63] the
// checksum (bytes 0..63 sum to 0xFF). Pure, tested on the PC.
bool soul_by_is_enter_frame(const uint8_t *buf, uint32_t len);

// Where the trailer tag is: the 8-byte tag at `header` must be "KB" + a
// UUID starting 0x11 or 0x12, and it must appear exactly once in
// [from, to - 8]. 0 if not. Pure (the caller passes the flash as memory).
uint32_t soul_by_find_trailer(const uint8_t *header, const uint8_t *mem,
                              uint32_t mem_base, uint32_t from, uint32_t to);

#if defined(SOUL_BYTECH)
// Image CRC (build.py) and flash size: false = this start must not run
bool soul_by_start_ok(void);
// Back to the BY updater: trailer zeroed (when there is one), reset. Safe
// from any state, including fault handlers. Never returns.
__attribute__((noreturn)) void soul_by_leave(void);
// The trailer tag's address in flash, 0 when none (installed some other way)
uint32_t soul_by_trailer(void);
#if defined(SOUL_BYTECH_HS_PHY)
// Geehy's embedded high-speed PHY on PB14/PB15, as the stock firmware
// switches it on (untested with TinyUSB, see docs/BYTECH.md)
void soul_by_hs_phy_init(void);
#endif
#endif
