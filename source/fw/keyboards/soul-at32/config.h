/*
 * Soul AT32 HE: one build for any Artery AT32F405 Hall effect keyboard
 * (RongYuan RY5088 boards, MadLions V2, ...). See include/soul_at32.h.
 *
 * Nothing board-specific is compiled in. The scan, key order, default keymap
 * and Esc / Caps / WASD keys come from the wiring block the Soul HE key
 * finder writes on the keyboard. Without a block the keyboard still comes up
 * on USB (scanning nothing) so the key finder can run.
 *
 * Installed and removed through the chip's own ROM recovery mode (BOOT pad
 * held at plug-in, USB 2E3C:DF11), which no firmware can overwrite. Holding
 * Esc at plug-in, or the program's "update mode" button, jumps back to it.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#define SOUL_AT32_UNIVERSAL 1
// Clean Read (2.18): sample each key for 28.5 ADC cycles, not 7.5 (board_def.h),
// so the ADC's sampling capacitor lets go of the previous key's reading
// (carry-over: a key read right after a pressed one showed a ghost of it,
// the X68 HE phantom D). One conversion: 20 -> 41 cycles at 27 MHz, about
// 0.74 -> 1.52 us. src/soul_at32.c also waits at least SA_MIN_SETTLE_US
// after the select lines change while playing.
#define ADC_NUM_SAMPLE_CYCLES ADC_SAMPLETIME_28_5
// The generic build (recovery mode, 86 KB) is short of flash: the 2.10 extras
// that cost the most are left out (writes waiting in RAM while playing, the
// Lowest point save spread over scans, rest tracking paused under a hovering
// finger, the Mac mode release fix). The chatter, shallow-hold and USB
// re-send fixes stay in. The updater builds (RongYuan: Attack Shark X68 HE,
// ...; MadLions V2; SOUL_AT32_VENDOR) have the room and get all of 2.10.
#if !defined(SOUL_AT32_VENDOR)
#define SOUL_LEAN 1
// Key filter 2 (matrix_filter2.h): the constants for this many us a scan
// until the scan's own time is known
#if !defined(MATRIX_OLD_FILTER)
#define MATRIX_FILTER2 600
#endif
// The scan runs by itself (3.0, src/soul_at32.c "The chain")
#if !defined(SA_NO_CHAIN)
#define SA_CHAIN 1
#endif
// Quiet keys and "always reading" (round 9: the room for them comes from the
// compiler seeing the whole program at once, keyboard.json "lto"). No lights in
// this build, so nothing is taken off the readings (no MATRIX_COMMON_MODE)
#define MATRIX_QUIET_KEYS 1
#define MATRIX_LIVE 1
#define SA_LIVE_GAP_HELD 8
#define MATRIX_RT_GUARD 5
#endif
#include "soul_at32.h"
#if defined(SOUL_KEEP_CALLS)
// Seen as a whole, the compiler would fold these into their callers. The
// emulator tests (tests/kp_emu.py, chain_emu.py) stop at them and call them,
// and they test the very image that ships
__attribute__((noinline)) uint32_t timer_read(void);
__attribute__((noinline)) void analog_init(void);
__attribute__((noinline)) void matrix_init(void);
__attribute__((noinline)) void board_task(void);
__attribute__((noinline)) void hid_task(void);
__attribute__((noinline)) bool tud_mounted(void);
__attribute__((noinline)) bool tud_suspended(void);
__attribute__((noinline)) bool matrix_scan(void);
__attribute__((noinline)) bool matrix_still(void);
__attribute__((noinline)) uint32_t crc32_compute(const void *buf, uint32_t len, uint32_t crc);
#endif

// The USB port is chosen at power-up (board.c): the build has the high-speed
// descriptors, and full speed is used when the board is wired that way
#define BOARD_TUD_RHPORT (board_usb_rhport())

#if !defined(DEFAULT_ACTIVE_PROFILES)
#define DEFAULT_ACTIVE_PROFILES 4
#endif
#if !defined(DEFAULT_ACTIVE_LAYERS)
#define DEFAULT_ACTIVE_LAYERS 4
#endif

// Bootmagic: hold Esc while plugging in -> the chip's recovery mode
#define BOOTMAGIC_KEY (sa_key(0))
#define BOOTMAGIC_REL_MARGIN 400
#define BOOTMAGIC_MIN_ADC 0

#if !defined(SOUL_SETTINGS_OFFSET)
#define SOUL_SETTINGS_OFFSET 12288
#endif
#if !defined(SOUL_AT32_VENDOR)
// The generic build has almost no flash left (2.10): no main-loop speed
// counters (STATS 0xB3 is refused) and no live learning
// (include/soul_live.h: no lock, trim, menu keys or command 0xB5). The
// updater builds have them all. The 8-byte boot-protocol report (BIOS and
// boot menus, src/hid.c, Soul AT32 1.10.2) stays in every build.
#define SOUL_STATS 0
#define SOUL_LIVE 0
#endif

// Sensors read through the key finder's wiring can be noisier than the
// settings expect (Attack Shark X68 HE: phantom W / D holds with settings
// made on a MAD68, docs/CHANGES-2.15.md "phantom holds"). matrix.c: a reading
// within twice the noise band each key showed at calibration (or 1.2 x the
// noise measured since), plus this many counts, is at rest
#define MATRIX_NOISE_FLOOR 2
// The Soul AT32 scan has no frame counter (board_def.h), so the key filter
// runs once a scan. 1/16 a scan left a deep press 5 to 11 scans behind the
// sensor and slowed the speed Intent Trigger reads (round 3,
// SYNTHESIS-FIXES #1): 1/8, and alpha 3/4 for a reading 64 counts or more
// off (a key moving fast; spans near 700 counts). The phantom-hold PC test
// (tests/sa_holds_run.sh) passes with both, and checks the lag.
#define MATRIX_EMA_ALPHA_EXPONENT 3
#define MATRIX_LOOP_FAST_DELTA 64
#if defined(SOUL_AT32_VENDOR)
// The 2.10 sensor work (research/swarm-2026-12-19/sensors.md) in the
// updater builds that have the room: a Rapid Trigger let-go / re-press must move at least this many ADC
// counts, more on a noisier key (#3: a key held mid-travel cannot flip on
// noise, the X68 HE's phantom holds), and "Check my keys" takes each key's
// bottom from its deepest settled press in the first 3 minutes (#7)
// (No rest at the idle mean, sensors.md #2: with common-shift removal it
// left a MAD68 HE reading every key about 1.7 mm deep at rest, 2.10.2)
#define MATRIX_RT_GUARD 5
#define MATRIX_BOTTOM_CAPTURE_MS 180000
// The event log (0xB4 / 0xB6) with 64 events, not 256: RAM (96 KB here)
#if !defined(SOUL_EVENTS)
#define SOUL_EVENTS 64
#endif
// A key at rest or under a resting finger costs a tenth of a moving one (r7,
// src/matrix.c "Quiet keys"). -DMATRIX_NO_QUIET_KEYS: every key costs the
// same, as before (tests/sa_quiet_run.sh compares the two)
#if !defined(MATRIX_NO_QUIET_KEYS)
#define MATRIX_QUIET_KEYS 1
#endif
#endif
// A key held at plug-in is told by its own rest reading from the finder
// (analog_rest_hint), not by the median of all keys
#define ANALOG_HAS_REST_HINT 1

// The program can read the chip (flash, option bytes, IDs) to keep a copy
#define BOARD_HAS_READ_MEMORY

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)

#if defined(SOUL_LIGHT)
// Lighting (the RongYuan and MadLions V2 updater builds; build.py
// _soul.light_page): the LED count, places, key LEDs and the brightness
// ceiling come from the light block the Soul HE program saves on the
// keyboard (include/soul_light.h). Without one every LED stays dark.
#include "soul_light.h"
#define RGB_RUNTIME_LAYOUT 1
#define RGB_NUM_LEDS SL_MAX_LEDS
#define RGB_MATRIX_ROWS SL_MATRIX_ROWS
#define RGB_MATRIX_COLS SL_MATRIX_COLS
#define RGB_MAX_BRIGHTNESS (sl_rt_max)
#define RGB_CAPS_LOCK_KEY (sa_key(1))
#define RGB_DEFAULT_EFFECT RGB_EFFECT_RAINBOW_PINWHEELS
#define RGB_DEFAULT_HUE 0
#define RGB_DEFAULT_SAT 255
#define RGB_DEFAULT_VAL 210
#define RGB_DEFAULT_SPEED 70
// The LED current pulls every sensor's supply: every reading loses the
// median movement of the keys at rest (matrix.c), at most this many counts
// (keys further off their rest are not counted)
#define MATRIX_COMMON_MODE 120
// The lighting settings sit after the rest (eeconfig.h): settings saved by
// a build without lighting keep their place
#define EECONFIG_RGB_AT_END 1
// Soul AT32 settings have only ever had this version (the migrations
// describe older layouts with the lighting in the middle)
#define EECONFIG_NO_MIGRATION 1
#endif

#if defined(SA_CHAIN)
// The scan that runs by itself (src/soul_at32.c "The chain"), and what it
// makes possible
// Work while it settles (r6): the matrix gets the keys a column at a time
// (hardware/at32f405xx/board_def.h)
#define SA_SETTLE_WORK 1
// The wait after the select lines change until the keyboard has learnt a
// shorter one (us, "Learnt settle"), wirings the key finder saved without
// their own times
#define SA_PLAY_SETTLE_US 20
#if !defined(SA_MADLIGHT_SETTLE_US)
#define SA_MADLIGHT_SETTLE_US SA_PLAY_SETTLE_US
#endif
// The chain counts its frames (ANALOG_HAS_FRAME_COUNT); the key filter stays
// what it was without (MATRIX_EMA_ALPHA_EXPONENT, MATRIX_LOOP_FAST_DELTA)
#define MATRIX_FRAME_EMA_EXPONENT 3
#define MATRIX_FRAME_EMA_FAST_DELTA 64
// The matrix tells the layout when a key changed and runs it after each
// column: a change goes to USB in the middle of the scan (src/layout.c)
#define MATRIX_CHANGE_HOOK 1
#if defined(MATRIX_QUIET_KEYS) && defined(MATRIX_FILTER2) && defined(MATRIX_COMMON_MODE)
// (round 8) Keys that move or are held are read between the addresses of the
// scan (src/matrix.c "Live read")
#define MATRIX_LIVE 1
#endif
#endif
