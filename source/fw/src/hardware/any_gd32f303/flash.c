/*
 * GD32F303 flash for the movable Soul (include/soul_any_fpec.h).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

// The first bank only: the second has other registers
static uint32_t gd_flash_kb(void) {
  const uint32_t kb = *(const volatile uint16_t *)0x1FFFF7E0u;
  return kb < 64 || kb == 0xFFFF ? 256 : kb > 512 ? 512 : kb;
}
#define FPEC_KB() gd_flash_kb()
#define FPEC_ERRORS 0x14u // program, write protection
#define FPEC_RAM_END 0x20018000u
#include "soul_any_fpec.h"
