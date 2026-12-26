/*
 * Movable images on chips with 2 KB flash pages found at run time: what
 * soul_any_fpec.h gives and what the wiring blocks do with it.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once
#include "soul_any.h"

#define ANY_PAGE 2048u
#define ANY_WIRE_PAGES 2u // the wiring block, SOULWIRE; then the settings

bool any_page_erase(uint32_t page);
bool any_page_program(uint32_t addr, const uint32_t *w, uint32_t n); // onto erased words
bool any_page_own(uint32_t page); // one of Soul's own pages
