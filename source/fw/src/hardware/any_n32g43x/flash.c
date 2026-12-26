/*
 * N32G43x flash for the movable Soul (include/soul_any_fpec.h).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

// 32 KB steps in the chip's ID word (Nations SDK n32g43x_dbg.c)
static uint32_t n32_flash_kb(void) {
  const uint32_t kb = (*(const volatile uint32_t *)0xE0042000u >> 16 & 15u) * 32u;
  return kb == 64 || kb == 128 ? kb : 128;
}
#define FPEC_KB() n32_flash_kb()
#define FPEC_ERRORS 0x5Cu // PG, PV, WRP, EV
#define FPEC_RAM_END 0x20008000u
#include "soul_any_fpec.h"
