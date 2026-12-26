/*
 * Soul Instant 68: the readers' flash writer (instant/loader/stm32g4_flash.c)
 * in this build. One of its own functions has the name of a function in
 * Artery's library, whose header it includes: give it another one here.
 *
 * GPL-3.0-or-later.
 */
#include "hardware/hardware.h"

#if defined(SOUL_INSTANT)
#include "at32f402_405.h"
#define flash_unlock g4_flash_unlock
#include "stm32g4_flash.c"
#endif
