/*
 * The small movable Soul for N32G43x (N32G432 / N32G435): the same
 * sources as soul-any-n32g43x, with what include/soul_small.h lists left out,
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

#include "../soul-any-n32g43x/config.h"
