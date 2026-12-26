/*
 * The small movable Soul for Artery AT32F402 / AT32F405: the same
 * sources as soul-any-at32f405, with what include/soul_small.h lists left out,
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
#define SOUL_AT32_VENDOR SOUL_VENDOR_ANY
#define SOUL_ANY_ERASED 0xFFFFFFFFu
#define SA_SETTLE_WORK 1
#define SA_CHAIN 1
#define SA_PLAY_SETTLE_US 20
#define SA_MADLIGHT_SETTLE_US 16
#define SA_PLAY_SAMPLE 0
#define MATRIX_FRAME_EMA_EXPONENT 3
#define MATRIX_FRAME_EMA_FAST_DELTA 64
#define MATRIX_CHANGE_HOOK 1
#define MATRIX_BOTTOM_OUT_SETTLE_FRAMES 25
#define SOUL_LEAN 1
#define EECONFIG_NO_MIGRATION 1
#define SOUL_SETTINGS_OFFSET 4096
#define DEFAULT_ACTIVE_PROFILES 2
#define DEFAULT_ACTIVE_LAYERS 3
#define SOUL_STATS 0
#define SOUL_LIVE 0
#define SOUL_EVENTS 0
#define SOUL_ONBOARD 0
#include "../soul-at32/config.h"
#include "soul_vendor.h"
#include "soul_any.h"
#define SOUL_ANY_CHIP SOUL_ANY_CHIP_AT32F405
