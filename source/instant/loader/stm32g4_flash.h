/* STM32G431 halt, flash and boot settings over SWD. GPL-3.0-or-later. Portable. */
#pragma once
#include "instant_loader.h"

/* reader must be selected (swd_select). reset_wire: catch the chip with RRST, else through the debug part. progress may be NULL. *detail as in instant_loader_error_t */
instant_loader_error_t g4_program(const uint8_t *image, uint32_t size, bool reset_wire, bool *wrote, uint8_t *progress, uint32_t *detail);
/* Let the core run free after the next reset, whatever state it is in */
void g4_let_go(void);
