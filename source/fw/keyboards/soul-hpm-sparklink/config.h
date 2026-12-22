/*
 * Soul HPM HE behind the SparkLink XS117 bootloader: the soul-hpm build
 * (src/soul_at32.c key finder on the HPM5300) linked at 0x80021000 inside a
 * SparkLink app file, for the Everglide AE64 Pro / SU75 Pro V1, WLMOUSE
 * Ying75, Chilkey Slice75 HE and other XS117 boards.
 * Built and checked in an emulator, never run on a keyboard.
 *
 * Goes on and comes off through SparkLink's own updater with the case shut
 * (app/sparklink.mjs). "Update mode" and Esc held at plug-in write the
 * bootloader's update marker; the stock firmware waits in the bootloader's
 * backup bank. See fw/hardware/hpm5300/sparklink.h and docs/SPARKLINK.md.
 * SOUL_SPARKLINK itself comes from keyboard.json "_soul.defines" so every
 * file sees it.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#include "../soul-hpm/config.h"
