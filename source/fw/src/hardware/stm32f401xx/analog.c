/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

// STM32F401/F411: the same ADC1, DMA2, TIM10, CRC, flash controller and TIM3
// as the STM32F405, with the same peripheral clocks (APB1 timers 84 MHz, APB2
// 84 MHz, ADC 21 MHz), so the F405 driver file is used as it is. Its settings
// come from this driver's board_def.h.
#include "../stm32f405xx/analog.c"
