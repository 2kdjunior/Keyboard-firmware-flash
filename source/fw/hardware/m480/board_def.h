/*
 * Nuvoton M480 board definitions (docs/NUVOTON.md).
 *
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

#pragma once

// Only the universal key finder build runs on the M480 so far: the scan and
// the analog API come from src/soul_at32.c (keyboards/soul-m480)
#if !defined(SOUL_AT32_UNIVERSAL)
#error "m480: only the universal build (keyboards/soul-m480) exists for this chip"
#endif

// ADC resolution in bits, set by `scripts/make.py`
#if ADC_RESOLUTION != 12
#error "Unsupported ADC resolution"
#endif

// The M480's flash is mapped at 0 (APROM), not at 0x08000000
#define M480_APROM_BASE 0x00000000u
#define M480_LDROM_BASE 0x00100000u
#define M480_LDROM_SIZE 0x1000u
#define M480_CONFIG_BASE 0x00300000u

// What the universal builds' scan gives the matrix
#include "hardware/sa_chain_def.h"
