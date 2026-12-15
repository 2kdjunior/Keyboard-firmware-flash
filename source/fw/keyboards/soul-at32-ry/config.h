/*
 * Soul AT32 HE installed through RongYuan's own updater (3151:502A: Attack
 * Shark, MonsGeek, Akko, Ajazz, Epomaker, ... RY5088 boards): no case
 * opening. See include/soul_vendor.h for the safety net.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

// Before soul_vendor.h, which declares the vendor-only calls
#define SOUL_AT32_VENDOR SOUL_VENDOR_RONGYUAN
#include "../soul-at32/config.h"
#include "soul_vendor.h"

// USB-C goes to the full-speed core (PA11/PA12)
#define SOUL_AT32_USB_PORT 0
