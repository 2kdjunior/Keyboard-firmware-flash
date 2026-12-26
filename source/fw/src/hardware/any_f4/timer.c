/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#include "any_chip.h"

static volatile uint32_t counter;

void timer_init(void) { SysTick_Config(F_CPU / 1000); }

uint32_t timer_read(void) { return counter; }

void SysTick_Handler(void) { counter++; }
