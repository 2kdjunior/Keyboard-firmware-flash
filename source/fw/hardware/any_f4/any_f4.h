// The movable Soul on STM32F4-class chips: between its own files
#pragma once
#include "any_chip.h"
#include "soul_any.h"

uint32_t f4_sector_start(uint32_t addr);
uint32_t f4_sector_size(uint32_t addr); // 0: not flash of this chip
bool f4_flash_erase(uint32_t start);
bool f4_flash_program(uint32_t addr, const uint32_t *w, uint32_t n);
uint32_t f4_wire_sector(void); // the sector of the wiring blocks
bool f4_crystal(void);         // a crystal runs the clocks
