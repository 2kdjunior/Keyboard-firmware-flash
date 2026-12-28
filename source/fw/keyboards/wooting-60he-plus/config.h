/*
 * Soul 60HE+: board settings for the Wooting 60HE+ (GD32F303, 31E3:1320).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 *
 * The pins below were read from openwoot (https://github.com/Mewski/openwoot,
 * MIT, Copyright (c) 2026 Mewski), boards/wooting-60he-plus and
 * crates/openwoot-gd32f3, which took them from the stock firmware. Nothing
 * here has been run on a keyboard, by openwoot or by Soul.
 */

#pragma once

// Firmware sits behind the Wooting bootloader (0x08000000-0x08006FFF), which
// is never written. board_enter_bootloader() asks it to stay in update mode
// through backup data register 0 (0x504), see src/hardware/gd32f30x/board.c.
#define BOARD_BOOTLOADER_WOOTING 1

// PB5 enables the IS31FL3741 LED driver. Soul has no lighting for this board
// yet, so it is held low and the LEDs stay dark.
#define BOARD_GPIO_LOW_PORTS {GPIOB}
#define BOARD_GPIO_LOW_PINS {GPIO_PIN_5}

// D+ pull-up on PA15 (high = attached)
#define BOARD_USB_PULLUP_PORT GPIOA
#define BOARD_USB_PULLUP_PIN GPIO_PIN_15

// Four 16:1 multiplexers share the address lines PB0, PB1, PB10, PB11 and are
// all enabled together (active-low enables), one per ADC input
#define ADC_MUX_ENABLE_PORTS {GPIOB, GPIOB, GPIOC, GPIOC}
#define ADC_MUX_ENABLE_PINS {GPIO_PIN_8, GPIO_PIN_9, GPIO_PIN_13, GPIO_PIN_14}

// The sensors' zero-field level is a reference voltage on PA4 (ADC channel
// 4), converted with every multiplexer address. A key moves away from it in
// either direction: Soul uses 2048 + |reading - reference|. If the reference
// reads 0, openwoot's fallback 2482 is used.
#define ADC_REFERENCE_CHANNEL 4
#define ANALOG_REFERENCE_FALLBACK 2482

// Settle time after changing the multiplexer address
#define ADC_SAMPLE_DELAY 4

// 3.0: 4 conversions a reading instead of 8. The 5 inputs then take 13.3 us
// an address instead of 26.7, a scan about 300 us instead of 515, and the key
// filter averages over the same time as before, so nothing is lost.
#define ADC_HW_OVERSAMPLE_RATIO ADC_OVERSAMPLING_RATIO_MUL4
#define ADC_HW_OVERSAMPLE_SHIFT ADC_OVERSAMPLING_SHIFT_2B

// 3.0: the noise floor, the Rapid Trigger guard, quiet keys (a key at rest
// costs a tenth of a moving one), key changes sent in the middle of a scan,
// and the key filter for the time of a scan: 16 addresses of 4 us
// settling, 5 x 4 conversions of 20 cycles at 30 MHz (13.3 us) and about 2 us
// of interrupts (calculated)
#define MATRIX_NOISE_FLOOR 1
#define MATRIX_RT_GUARD 5
#if !defined(MATRIX_NO_QUIET_KEYS)
#define MATRIX_QUIET_KEYS 1
#endif
#define MATRIX_CHANGE_HOOK 1
#define MATRIX_FILTER2 310
#if !defined(MATRIX_NO_QUIET_KEYS)
// "Always reading" (3.2): a key that moves or is held is read again between
// the multiplexer addresses, with the whole settle time (analog_live_gd.h), as
// on the MAD68 HE Limited (its config.h says why these numbers). After so many
// addresses, each of which makes a scan a sixteenth longer.
#define MATRIX_LIVE 1
#define MATRIX_LIVE_SWITCH 1
#if !defined(MATRIX_LIVE_EVERY_MOVING)
#define MATRIX_LIVE_EVERY_MOVING 2
#define MATRIX_LIVE_EVERY_HELD 7
#endif
#define MATRIX_LIVE_TURN_US 10
#define MATRIX_RT_GUARD_SLOW 6
#endif
// 5 ms, counted in scans
#define MATRIX_BOTTOM_OUT_SETTLE_FRAMES 16

// Bootmagic: hold Esc while plugging in -> the Wooting bootloader's update
// mode. (The bootloader's own combo, Fn + Backspace at plug-in, works without
// Soul and is the one to rely on.)
#define BOOTMAGIC_KEY 0
#define BOOTMAGIC_REL_MARGIN 400
#define BOOTMAGIC_MIN_ADC 0

#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4
#define SOUL_SETTINGS_OFFSET 12288

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)
