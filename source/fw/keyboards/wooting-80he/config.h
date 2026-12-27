/*
 * Soul 80HE: board settings for the Wooting 80HE (GD32F425, 31E3:1400).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 *
 * The pins below were read from openwoot (https://github.com/Mewski/openwoot,
 * MIT, Copyright (c) 2026 Mewski), boards/wooting-80he and
 * crates/openwoot-gd32f4. Nothing here has been run on a keyboard.
 */

#pragma once

// Firmware sits behind the Wooting bootloader (0x08000000-0x08007FFF), which
// is never written. board_enter_bootloader() asks it to stay in update mode
// through RTC backup register 0 (0x504), see src/hardware/gd32f4xx/board.c.
#define BOARD_BOOTLOADER_WOOTING 1

// USB3300-style ULPI PHY: reset line PC10 (low while the pins are set up)
#define BOARD_ULPI_RESET_PORT GPIOC
#define BOARD_ULPI_RESET_PIN GPIO_PIN_10

// PB8 enables the IS31FL3741 LED driver. Soul has no lighting for this board
// yet, so it is held low and the LEDs stay dark.
#define BOARD_GPIO_LOW_PORTS {GPIOB}
#define BOARD_GPIO_LOW_PINS {GPIO_PIN_8}

// Six 16:1 multiplexers share the address lines PA8-PA11 and are all enabled
// together (active-low enables), one per ADC input
#define ADC_MUX_ENABLE_PORTS {GPIOB, GPIOB, GPIOC, GPIOC, GPIOC, GPIOC}
#define ADC_MUX_ENABLE_PINS                                                    \
  {GPIO_PIN_14, GPIO_PIN_15, GPIO_PIN_6, GPIO_PIN_7, GPIO_PIN_8, GPIO_PIN_9}

// The sensors read 2048 with no magnet and move away from it in either
// direction as the key goes down: Soul uses |reading - 2048|
#define ANALOG_FOLD_LEVEL 2048

// Settle time after changing the multiplexer address. openwoot waits 2 us;
// 4 us leaves margin and still scans 16 addresses in well under 1 ms.
#define ADC_SAMPLE_DELAY 4

// 3.0: the noise floor, the Rapid Trigger guard, quiet keys (a key at rest
// costs a tenth of a moving one), key changes sent in the middle of a scan,
// and the key filter for the time of a scan: 16 addresses of 4 us
// settling, 12 conversions of 27 cycles at 40 MHz (8.1 us) and about 1.5 us
// of interrupts (calculated)
#define MATRIX_NOISE_FLOOR 1
#define MATRIX_RT_GUARD 5
#if !defined(MATRIX_NO_QUIET_KEYS)
#define MATRIX_QUIET_KEYS 1
#endif
#define MATRIX_CHANGE_HOOK 1
#define MATRIX_FILTER2 218
#if !defined(MATRIX_NO_QUIET_KEYS)
// "Always reading" (3.2): a key that moves or is held is read again between
// the multiplexer addresses, with the whole settle time (analog_live_gd.h), as
// on the MAD68 HE Limited (its config.h says why these numbers). After so many
// addresses, each of which makes a scan a sixteenth longer.
#define MATRIX_LIVE 1
#define MATRIX_LIVE_SWITCH 1
#if !defined(MATRIX_LIVE_EVERY_MOVING)
#define MATRIX_LIVE_EVERY_MOVING 3
#define MATRIX_LIVE_EVERY_HELD 7
#endif
#define MATRIX_LIVE_TURN_US 10
#define MATRIX_RT_GUARD_SLOW 6
#endif
// 5 ms, counted in scans
#define MATRIX_BOTTOM_OUT_SETTLE_FRAMES 23

// Bootmagic: hold Esc while plugging in -> the Wooting bootloader's update
// mode. (The bootloader's own combo, Pause + Right arrow at plug-in, works
// without Soul and is the one to rely on.)
#define BOOTMAGIC_KEY 0
#define BOOTMAGIC_REL_MARGIN 400
#define BOOTMAGIC_MIN_ADC 0

// 4 profiles x 4 layers. The last 4 KB of the 16 KB settings space holds the
// Soul settings, see src/soul.c.
#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4
#define SOUL_SETTINGS_OFFSET 12288

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)
