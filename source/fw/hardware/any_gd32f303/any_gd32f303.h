#pragma once
#include "any_chip.h"
#include "soul_any.h"

#define GD_PAGE 2048u
#define GD_WIRE_PAGES 2u // the wiring block, SOULWIRE; then the settings

bool gd_flash_erase(uint32_t page);
bool gd_flash_program(uint32_t addr, const uint32_t *w, uint32_t n);
bool gd_own_page(uint32_t page); // one of Soul's own pages
