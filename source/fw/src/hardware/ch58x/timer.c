/*
 * Milliseconds from the core's SysTick, free running at HCLK (board.c
 * starts it and widens it to 64 bits): no interrupt.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#include "hardware/hardware.h"

#include "ch58x.h"
#include "ch58x_board.h"

void timer_init(void) { ch58x_systick_start(); }

uint32_t timer_read(void) {
  return (uint32_t)(ch58x_cycles64() / (F_CPU / 1000));
}
