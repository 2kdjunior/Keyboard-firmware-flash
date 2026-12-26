// What src/soul_any_start.c needs to know about this chip family
#pragma once
#include "gd32f30x.h"
#define ANY_ROM_BASE 0x1FFFF000u // GigaDevice's ROM loader (serial port only)
// The backup registers are 16 bits wide: src/soul_any_start.c asks these
#define ANY_KEEP_FN 1
unsigned long any_hw_keep_get(unsigned long i);
void any_hw_keep_set(unsigned long i, unsigned long v);
