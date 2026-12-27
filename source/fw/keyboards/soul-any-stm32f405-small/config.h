/*
 * The small movable Soul for STM32F405 / F407, Geehy APM32F405 / F407: the same
 * sources as soul-any-stm32f405, with what include/soul_small.h lists left out,
 * for keyboards whose maker's firmware is short (docs/ANY-CHIP.md "The small
 * images").
 *
 * NOT tried on a keyboard: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#define EECONFIG_NO_MIGRATION 1
#define SOUL_STATS 0
#define SOUL_LIVE 0
#define SOUL_EVENTS 0
#define SOUL_ONBOARD 0
#define SOUL_LEAN 1

#include "../soul-any-stm32f405/config.h"

#undef DEFAULT_ACTIVE_PROFILES
#undef DEFAULT_ACTIVE_LAYERS
#define DEFAULT_ACTIVE_PROFILES 2
#define DEFAULT_ACTIVE_LAYERS 3
