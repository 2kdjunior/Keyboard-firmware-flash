/*
 * HPM5300 milliseconds: the machine timer counts the 24 MHz crystal
 * oscillator (board.c), no interrupt needed.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#include "hpm_soc.h"

void timer_init(void) {}

uint32_t timer_read(void) {
  // 64-bit counter read as two words: read high, low, high again until the
  // high word holds still
  const volatile uint32_t *mtime = (const volatile uint32_t *)&HPM_MCHTMR->MTIME;
  uint32_t hi, lo;
  do {
    hi = mtime[1];
    lo = mtime[0];
  } while (hi != mtime[1]);
  const uint64_t ticks = ((uint64_t)hi << 32) | lo;
  return (uint32_t)(ticks / (HPM_MCHTMR_HZ / 1000u));
}
