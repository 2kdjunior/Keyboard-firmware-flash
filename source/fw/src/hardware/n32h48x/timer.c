/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#include "hardware/hardware.h"

#include "n32h48x.h"

#if !defined(SA_CHAIN) // (else SysTick times the scan: soul_chain_port.h)
// 1 ms SysTick on the 240 MHz core clock the maker's bootloader sets up
static volatile uint32_t counter;

void timer_init(void) { SysTick_Config(F_CPU / 1000); }

uint32_t timer_read(void) { return counter; }

//--------------------------------------------------------------------+
// Interrupt Handlers
//--------------------------------------------------------------------+

void SysTick_Handler(void) { counter++; }
#endif
