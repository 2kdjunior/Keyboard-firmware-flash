/*
 * Milliseconds from the core's 64-bit SysTick, free running at HCLK
 * (board.c starts it): no interrupt.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#include "hardware/hardware.h"

#include "ch32v30x.h"
#include "ch32v_board.h"

void timer_init(void) { ch32_systick_start(); }

uint32_t timer_read(void) {
  return (uint32_t)(ch32_cycles64() / (F_CPU / 1000));
}
