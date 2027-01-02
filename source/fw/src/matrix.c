/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

#include "matrix.h"

#if defined(MATRIX_QUIET_KEYS)
#include <string.h>
#endif

#include "distance.h"
#include "eeconfig.h"
#include "hardware/hardware.h"
#include "layout.h"
#include "lib/bitmap.h"
#if defined(MATRIX_FILTER2)
#include "matrix_filter2.h"
#include "matrix_track.h"
#endif
#include "soul.h"
#include "soul_live.h"
#include "soul_rest.h"
#include "soul_plus.h"
#include "soul_events.h"
#include "wear_leveling.h"

__attribute__((always_inline)) static inline uint16_t
matrix_analog_read(uint8_t key) {
#if defined(SA_CHAIN)
  // (analog_read without its call: it is in the loop over every key)
  extern uint16_t sa_values[];
  return sa_values[key];
#elif defined(MATRIX_INVERT_ADC_VALUES)
  return ADC_MAX_VALUE - analog_read(key);
#else
  return analog_read(key);
#endif
}

/**
 * @brief Bottom-out threshold (ADC counts from rest to bottom-out) of a key
 *
 * The saved per-key threshold when there is one, else the keyboard's initial
 * threshold. (Taking the larger of the two kept keys with less travel than
 * the initial threshold from ever reaching full distance.)
 */
__attribute__((always_inline)) static inline uint16_t
matrix_bottom_out_threshold(uint8_t key) {
  const uint16_t saved = eeconfig->bottom_out_threshold[key];
  return (saved >= MATRIX_MIN_SAVED_THRESHOLD && saved <= ADC_MAX_VALUE)
             ? saved
             : eeconfig->calibration.initial_bottom_out_threshold;
}

__attribute__((always_inline)) static inline uint16_t
matrix_bottom_out_value(uint8_t key, uint16_t rest_value) {
  return (uint16_t)M_MIN((uint32_t)rest_value + matrix_bottom_out_threshold(key),
                         ADC_MAX_VALUE);
}

key_state_t key_matrix[NUM_KEYS];

// The switches' travel curve (distance.h), and the setting it is from
static distance_curve_t curve;
#if defined(SOUL_SETTINGS_OFFSET)
static uint8_t curve_is;
#endif
#define SOUL_ULTRA_READING 7    // of 1023, 0.10 mm on the standard curve
#define SOUL_REBOUND_READING 24 // 0.3 mm
// What runs once a key every 100 ms, or only at power-up: small, not fast
// (the room pays for the rest)
#if defined(MATRIX_QUIET_KEYS) && defined(__arm__)
#define MATRIX_COLD                                                            \
  __attribute__((noinline, optimize("Os", "no-move-loop-invariants",           \
                                    "no-schedule-insns2")))
#else
#define MATRIX_COLD
#endif
MATRIX_COLD __attribute__((noinline)) static void matrix_curve_load(void) {
#if defined(SOUL_SETTINGS_OFFSET)
  curve_is = soul_settings->switch_curve;
  curve = distance_curve(curve_is);
  // (the readings where the standard curve gets to them)
  soul_points.ultra =
      curve_is ? distance_at(curve, SOUL_ULTRA_READING) : SOUL_ULTRA_POINT;
  soul_points.rebound =
      curve_is ? distance_at(curve, SOUL_REBOUND_READING) : SOUL_REBOUND_POINT;
#else
  curve = distance_curve(0);
#endif
}
// Once a scan: the settings may have been reset or put back from a copy
static inline void matrix_curve_check(void) {
#if defined(SOUL_SETTINGS_OFFSET)
  if (curve_is != soul_settings->switch_curve)
    matrix_curve_load();
#endif
}

#if defined(SOUL_SETTINGS_OFFSET)
intent_state_t intent_state[NUM_KEYS];
// When each Rapid Trigger press (not Intent Trigger) started: the hold guard
static uint32_t rt_down_us[NUM_KEYS];
#endif

// Bitmap for tracking which keys have Rapid Trigger disabled
static bitmap_t rapid_trigger_disabled[] = MAKE_BITMAP(NUM_KEYS);

// Fractional part of the filter, 1/16 counts: the filter's state is
// `adc_filtered * 16 + ema_frac` (-8..7), so `adc_filtered` stays the rounded
// 12-bit value and the filter still settles exactly on its input
#if defined(MATRIX_FILTER2)
// Key filter 2 (matrix_filter2.h): for this many us a scan
static mf2_key_t mf2_key[NUM_KEYS];
#if defined(MATRIX_LIVE) && MATRIX_FILTER2 <= 550
// (a key that moves is read often, live readings or not)
#define MF2_NOW MF2_LEAST_FAST
#elif defined(ANALOG_HAS_SCAN_US)
// ... or, where the board and what it has learnt decide that, for the scan
// that runs, and whether there are live readings between (matrix_pace)
static uint8_t mf2_least = MF2_LEAST_FAST;
#define MF2_NOW mf2_least
#if defined(SA_LIVE_EVEN)
// (... and for the live readings: on a slow scan those are 300 us and more
// apart as well, and to wait for a second one that agrees is late)
#define MF2_LIVE mf2_least
#endif
#else
#define MF2_NOW MF2_LEAST(MATRIX_FILTER2)
#endif
#if !defined(MF2_LIVE)
#define MF2_LIVE MF2_LEAST_FAST
#endif
#define EMA_FRAC(i) (mf2_key[i].frac)
// Added to every key's level this frame: half of how far the common shift
// moved in the last one (a lighting step is not a finger)
static int32_t mf2_shift;
#else
static int8_t ema_frac[NUM_KEYS];
#define EMA_FRAC(i) (ema_frac[i])
#endif
// Rest value after the boot calibration: rest tracking stays near it
static uint16_t boot_rest[NUM_KEYS];
// Lowest / highest filtered value in the current rest tracking window
// (quiet keys, r7: in quiet_t below, next to what the scan loop needs)
#if !defined(MATRIX_QUIET_KEYS)
static uint16_t window_min[NUM_KEYS];
static uint16_t window_max[NUM_KEYS];
#define WINDOW_MIN(i) window_min[i]
#define WINDOW_MAX(i) window_max[i]
#endif
// Keys that were pressed at some point of the current window
static bitmap_t window_pressed[] = MAKE_BITMAP(NUM_KEYS);
// Rest tracking windows in a row a key has been still
static uint8_t still_windows[NUM_KEYS];
// Keys in a Rapid Trigger / Intent Trigger press state (down, or let go and
// not back at the top yet) at some point of the current window, and the
// windows since each key was last pressed (up to 255)
// (SOUL_LEAN, a build short of flash: left out)
#if !defined(SOUL_LEAN)
#define MATRIX_REST_PAUSE 1
static bitmap_t window_active[] = MAKE_BITMAP(NUM_KEYS);
static uint8_t windows_since_press[NUM_KEYS];
#endif
// Scans in a row that make a bottom-out reading a settled one: about 6 ms
// (at least 8 scans)
#if defined(ANALOG_HAS_SCAN_US)
static uint8_t settle_frames = 8;
#define SETTLE_FRAMES settle_frames
#else
#define SETTLE_FRAMES MATRIX_BOTTOM_OUT_SETTLE_FRAMES
#endif
// Frames in a row a key has read settled past its bottom-out value
static uint8_t bottom_settle[NUM_KEYS];
// Keys whose bottom-out value has grown since the boot calibration
static bitmap_t bottom_learned[] = MAKE_BITMAP(NUM_KEYS);
// What is known of a key's rest
static uint8_t rest_is[NUM_KEYS];
// ... it may be off: the common movement jumped or the rests moved together,
// and the key has not been seen at rest since
#define REST_MOVED MATRIX_REST_MOVED
// ... and it is found as soon as the key is still: held at plug-in (rest set to
// the median of all keys), or off after the rests moved
#define REST_HELD MATRIX_REST_HELD
// ... a finger pressed the key: it was seen to go down further than any shift
// explains. Its rest stays until it is let go, however still it is
#define REST_OWN 4
// ... it went down like that in the last window: so, unless it turns out now
// that every key did. With REST_OWN: it was back up in the last window
#define REST_GOES 8
// Spike gate: the raw readings of the last two frames
#if !defined(MATRIX_FILTER2)
static uint16_t raw_prev[NUM_KEYS];
static uint16_t raw_prev2[NUM_KEYS];
#endif
// Bottom-out learning: keys more than half way down (a press in progress),
// the most a settled reading of the current press went past the bottom-out
// value, and the same for the last press that went past it
static bitmap_t deep_press[] = MAKE_BITMAP(NUM_KEYS);
// ... and the current press settled at the bottom-out value (not past it)
static bitmap_t deep_at_bottom[] = MAKE_BITMAP(NUM_KEYS);
static uint16_t deep_now[NUM_KEYS];
static uint16_t deep_last[NUM_KEYS];

#if defined(ANALOG_HAS_FRAME_COUNT)
// Last ADC frame the matrix has worked on
static uint32_t last_frame;
#endif

#if defined(MATRIX_NOISE_FLOOR)
// The board's own noise (Soul AT32): how far above its rest value a key's
// filtered reading went while the keyboard calibrated with every key at
// rest, doubled, plus MATRIX_NOISE_FLOOR counts. A reading inside it is at
// rest (distance 0) whatever the settings ask for: no actuation point,
// Intent Trigger or Lowest point can sit in the noise, and a Continuous
// Rapid Trigger key that a wobble pressed comes back to the top and lets go
// (otherwise the hold guard keeps it down: a phantom hold).
static uint8_t noise_floor[NUM_KEYS];
// ... at most this many counts (a key held at plug-in moves in calibration)
#define MATRIX_NOISE_FLOOR_MAX 32
#endif
#if defined(MATRIX_COMMON_MODE)
// Every sensor moving the same way at once is not a key (the sensors'
// supply sagging with the LED current, USB load, temperature): the median of
// (reading - rest) over the keys at rest, x16, taken off every reading
static int32_t cm16;
#if defined(MATRIX_QUIET_KEYS)
// The same median from a count of the keys at each distance (-119..119), so
// no sorting (r7: sorting 61 noisy keys took thousands of instructions a
// frame), how many keys are under 0, and how many the board uses (0 = count)
static uint8_t cm_count[2 * MATRIX_COMMON_MODE];
static uint8_t cm_under, cm_used;
// Finding every key again (3.1.1, matrix_common_lost below): the shift most
// keys agree on, and since when (ms)
static int16_t lost_by;
static uint32_t lost_ms;
// Rest tracking windows in a row the common movement was a large one, and
// those left in which each key finds its own rest again (matrix_rebase)
static uint8_t cm_far, cm_settle;
// ... and it was matrix_common_lost that found it: keys looked pressed
static bool cm_was_lost;
// Where a key stood when still_windows began to count it as stuck (REST_OWN:
// the deepest it was)
static uint16_t stuck_at[NUM_KEYS];
// How far the common movement went lately (x16): what it was, a window or two
// behind
static int32_t cm_ref;
static uint32_t cm_step;
// Most the common movement may be, counts (it goes into the keys' rests long
// before, matrix_rebase)
#define MATRIX_COMMON_MOST 1000
// A fifth of the keys this far under the others (and a quarter of what they
// all moved): hands, not a shared movement
#define HANDS_FROM 8
#define HANDS_PART 5u
#else
static int16_t cm_dev[NUM_KEYS];
#define MATRIX_COMMON_MOST MATRIX_COMMON_MODE
#endif
static uint8_t cm_n;
#endif
#if defined(MATRIX_MEAN_REST) && !defined(MATRIX_NOISE_FLOOR)
#error "MATRIX_MEAN_REST needs MATRIX_NOISE_FLOOR"
#endif
#if defined(MATRIX_MEAN_REST)
// Rest at the idle mean (2.10, research/swarm-2026-12-19/sensors.md #2).
// libhmk's rest is the low edge of the key's noise: the noise itself then
// already reads 1-3 sigma "pressed", and a safe point has to clear all of it,
// a different amount on every key ("0.10 mm" fired at a different real depth
// on each key). Once a key has been measured still for a second its rest is
// the mean of its idle reading and it reads 0 up to the mean plus
// MATRIX_MEAN_SIGMAS x10 / 10 standard deviations of its own filtered
// reading (never under MATRIX_MEAN_GATE_MIN counts), so a point means the
// same real depth on every key. Until then (the first second after boot, a
// key held at plug-in) the low-edge rest and the noise floor above.
#if !defined(MATRIX_MEAN_SIGMAS)
#define MATRIX_MEAN_SIGMAS 55
#endif
#if !defined(MATRIX_MEAN_GATE_MIN)
#define MATRIX_MEAN_GATE_MIN (MATRIX_NOISE_FLOOR + 1)
#endif
// Still windows (MATRIX_REST_TRACK_INTERVAL each) before the mean is used
#if !defined(MATRIX_MEAN_READY_WINDOWS)
#define MATRIX_MEAN_READY_WINDOWS 10
#endif
// The mean and the spread: the average of the first this many still windows,
// then each window moves them 1/this of the way (rest tracking)
#define MATRIX_MEAN_AVG_WINDOWS 16
// Window sums: filtered x16 minus the window's first reading x16 (clamped to
// +-64 counts; a still window moves 6 at most), and its square
static uint16_t win_ref[NUM_KEYS];
static int32_t win_sum[NUM_KEYS];
static uint32_t win_sq[NUM_KEYS];
static uint16_t win_n;
// The idle mean, x16 (the rest value is it, rounded, once the key is ready)
static uint16_t mean16[NUM_KEYS];
// Mean square of the filtered reading around mean16, x256
static uint32_t mean_sq[NUM_KEYS];
// Still windows measured since boot / since the key was held
static uint8_t mean_n[NUM_KEYS];
// Reads 0 up to mean16 + this (x16); 0 = not ready (low-edge rest)
static uint16_t gate16[NUM_KEYS];
#endif
#if defined(MATRIX_RT_GUARD)
// Rapid Trigger noise guard (2.10, sensors.md #3): the filtered reading at
// the deepest point of a Rapid Trigger press / the highest since its let-go
static uint16_t rt_ext_adc[NUM_KEYS];
#endif
#if defined(SOUL_SETTINGS_OFFSET)
// Release-rebound guard (2.10) of the keys without Intent Trigger (one
// unused slot when the guard is left out, to save RAM)
static soul_rebound_t rebound[SOUL_REBOUND ? NUM_KEYS : 1];
#define REBOUND(i) (&rebound[SOUL_REBOUND ? (i) : 0])
#endif
#if defined(MATRIX_BOTTOM_CAPTURE_MS)
// "Check my keys" (2.10, sensors.md #7): for MATRIX_BOTTOM_CAPTURE_MS after
// the key stats are reset, each key's bottom-out value is its deepest settled
// reading of that time, lower than before or higher. Only a try (r9): what it
// changed is learned and saved once the program has read the result, and goes
// back when the check is stopped or just ends (matrix_bottom_capture)
static enum {
  CAPTURE_OFF,
  CAPTURE_ON,   // the program reads the idle numbers next
  CAPTURE_READ, // ... and the result after that
} capture;
static uint32_t capture_start;
// The travel at the start, the deepest settled one so far, frames settled
static uint16_t capture_span[NUM_KEYS];
static uint16_t capture_deep[NUM_KEYS];
static uint8_t capture_settle[NUM_KEYS];
#endif
#if defined(MATRIX_QUIET_KEYS)
//--------------------------------------------------------------------+
// Quiet keys (r7): a key at rest, or under a finger that only rests on it,
// costs a tenth of a key that moves.
//
// Every key's reading still goes through the spike gate and the filter in
// every scan, and its travel is worked out in every scan. While that travel
// stays inside the key's quiet range nothing it does can change (that is
// what the range is made of, matrix_quiet_set: under every point it could
// fire, let go or press again at, and too narrow for any speed Intent
// Trigger, the neighbour shadow or Echo Guard look for), so only what
// measures over time is kept up: the speed window, the rest tracking window,
// the common movement, the noise and the event log's last travels. The scan
// that takes it out of the range does all the work, in that same scan. Each
// key also gets the whole work once in as many frames as the board has keys
// (one key a frame), for what only waits for time to pass and for settings
// that changed.
//
// A key that is pressed, moves (3 units/ms or more), just let go (rebound
// guard), learns its bottom or records a trace is never quiet.
//--------------------------------------------------------------------+
#if !defined(MATRIX_NOISE_FLOOR) || defined(MATRIX_MEAN_REST) ||               \
    !defined(SOUL_SETTINGS_OFFSET) || !defined(MATRIX_RT_GUARD) ||             \
    !defined(ANALOG_HAS_KEY_COUNT)
#error "MATRIX_QUIET_KEYS: only tried with the Soul AT32 updater builds"
#endif
typedef struct {
  // Least filtered reading to stay quiet, or one of the two below (both more
  // than any reading, so the key gets the whole work)
  uint16_t adc;
  uint8_t lo;   // least travel (before the dead zones)
  uint8_t span; // most travel - lo
  // Lowest / highest filtered value in the current rest tracking window
  uint16_t min, max;
} quiet_t;
#define QUIET_AWAKE 0xFFFFu // it had the whole work in the last scan
#define QUIET_TURN 0xFFFEu  // it was quiet, its turn for the whole work
#if !SOUL_EVENTS
#define QUIET_NO_EVENTS_TOP 5 // SOUL_EV_GATE - 1
#endif
static quiet_t quiet[NUM_KEYS];
#define WINDOW_MIN(i) quiet[i].min
#define WINDOW_MAX(i) quiet[i].max
// The key whose turn it is
static uint8_t quiet_turn;
// This frame goes into the speed windows (SOUL_SPEED_MIN_DT_US apart)
static bool quiet_store;
static uint32_t quiet_store_us;
// Every SOUL_NOISE_EVERY * 2nd scan of a quiet key goes into its noise: about
// as many a second as before, when a scan took 420 us
#define QUIET_NOISE_EVERY 8u

#if defined(MATRIX_LIVE)
//--------------------------------------------------------------------+
// Live read (round 8): "always reading" the keys that matter now.
//
// A key that moves, is pressed or was just let go is read again after every
// scan address (every second one while nothing but held keys is live), so
// the keyboard sees it every 50-150 us instead of once a scan. Each reading
// (the average of 4) goes through the filter and decides the key at once.
// What counts scans or adds up over one (the bottom-out learning, the noise,
// the bump guard, the rest windows) still runs once a scan, on the key's own
// turn, with its newest live reading.
//--------------------------------------------------------------------+
#if !defined(MATRIX_QUIET_KEYS) || !defined(MATRIX_FILTER2) ||                \
    !defined(MATRIX_CHANGE_HOOK) || !defined(ANALOG_HAS_LIVE)
#error "MATRIX_LIVE: only tried with soul-at32-ml2 and mad68he-limited"
#endif
// A live reading after every so many columns, while a key on the list moves /
// while they are only held
#if !defined(MATRIX_LIVE_EVERY_MOVING)
#define MATRIX_LIVE_EVERY_MOVING 1
#endif
#if !defined(MATRIX_LIVE_EVERY_HELD)
#define MATRIX_LIVE_EVERY_HELD 2
#endif
#define LIVE_MAX ANALOG_LIVE_KEYS
typedef struct {
  uint32_t us;   // when its last worked-on reading was taken
  int16_t err;   // ... that reading minus the filtered value
  uint8_t fresh; // live readings since its last turn (up to 255)
  bool moving : 1;
  uint8_t busy : 7; // ms it still counts as moving (LIVE_BUSY_MS)
  track_t track; // where it is and how fast it goes (matrix_track.h)
#if defined(MATRIX_LIVE_TURN_US)
  uint32_t track_us; // the last reading that went into it
#endif
#if defined(SA_USB_LOCK)
  bool fast; // matrix_live_fast
#endif
} live_t;
// A key that moved this long ago still goes before keys that are only held
#if !defined(LIVE_BUSY_MS)
#define LIVE_BUSY_MS 30
#endif
static live_t live[LIVE_MAX];
static uint8_t live_key[LIVE_MAX];
#if !defined(ANALOG_LIVE_FAST)
static uint8_t live_ms; // when it last counted `busy` down
#endif
static uint8_t live_n;
// The list changed: tell the driver
static bool live_changed;
//--------------------------------------------------------------------+
// How surely each key is pressed (4.0)
//
// A press near the top waits a moment until it is no finger that only brushed
// the key: 0.2 to 1.5 ms, the one long wait left. How long it has to be goes by
// how often that happens, and that is a matter of the hand, not the keyboard. So
// each key counts its strokes: one that went on down (TRUST_REAL) is one more, a
// touch that was nearly as fast as a press and turned back takes TRUST_TOUCH of
// them away. From TRUST_HALF on the wait is half as long, from TRUST_QUARTER on
// a quarter (not on a slow scan): only a key that is touched like that less
// than once in a hundred strokes gets there and stays there. Never longer than
// before. In RAM only: every key starts careful.
//--------------------------------------------------------------------+
#if !defined(MATRIX_NO_TRUST)
#define MATRIX_TRUST 1
#define TRUST_REAL 48 // 0.75 mm
#define TRUST_TOUCH 64
#if !defined(TRUST_HALF) // (the checks: 0, every key as sure as can be)
#define TRUST_HALF 48
#endif
#if defined(MATRIX_FILTER2) && MATRIX_FILTER2 > 550
// (A slow scan: 0.3 ms between two readings. A quarter is one reading less, and a
// press at half of the speed limit went by the early point: sa_guard.py slow)
#undef TRUST_QUARTER
#elif !defined(TRUST_QUARTER)
#define TRUST_QUARTER 96
#endif
#define TRUST_MOST 160
// This stroke went on down / was nearly as fast as a press at its point
#define TRUST_WENT 1
#define TRUST_TOUCHED 2
#endif
#if defined(MT_ALONE)
// When the last live reading was worked on
static uint32_t live_last_us;
#endif
// matrix_scan_key is working on a live reading
bool matrix_live_pass;
#if defined(MATRIX_REPORT_FIRST)
// In matrix_scan_live
static bool matrix_live_work;
#endif
// The common movement for live readings (x16): follows a jump of more than
// LIVE_SHIFT_MIN within a few addresses, and cm16 otherwise. Once a scan is
// too late for a key read every 50 us: lights that come on would look like a
// finger (R3: thousands of false let-gos an hour in the model, 5 with this)
#if defined(MATRIX_COMMON_MODE)
static int32_t live16, live_shift;
#else
// (Nothing is taken off the readings on this board)
#define cm16 0
#define live16 0
#define live_shift 0
#endif
#define LIVE_SHIFT_MIN 40
// The address being worked on, and how far its resting keys usually are from
// the common movement (x16): their rests may all be a few counts off the
// same way
static uint8_t col_now;
#if defined(MATRIX_COMMON_MODE)
static int16_t col_usual[ANALOG_MAX_COLUMNS];
#endif
#define COL_USUAL_NEW INT16_MIN
#define COL_USUAL_NEAR 32
#endif

#if defined(MATRIX_LIVE) && defined(MATRIX_COMMON_MODE) &&                     \
    !defined(MATRIX_NO_COL_STEP) && !defined(MATRIX_NO_SHIFTS)
#define MATRIX_SHIFTS 1
//--------------------------------------------------------------------+
// Every sensor moves at once
//
// The lights come on, the supply settles: every reading jumps, and not every
// key's by the same amount. The common movement needs a scan or more for it,
// and what a key took more than the others looked like a finger until the rest
// tracking had it: keys pressed and let go by themselves for up to 40 ms.
//
// So from the first address on whose resting keys jump together (or once the
// common movement has gone SHIFT_SLOW in a moment) no key is worked on: each
// stays as it was. When the readings have stood still for SHIFT_STILL scans
// the common movement takes the shift, and each key's rest what that key took
// more or less. A finger that moved meanwhile is seen then, 1 ms later (a slow
// scan: 5 ms). Without a shift nothing here changes anything.
//--------------------------------------------------------------------+
static struct {
  uint8_t on;    // scans it has lasted and one, 0: none
  uint8_t still; // ... the last of them without movement
  uint8_t wait;  // scans until the next one may begin
  uint8_t ms;    // when `from` last went on
  int32_t by;    // how far it had gone when it last moved
  int32_t from;  // follows cm16 slowly (x16): lights that breathe are no shift
  int16_t last[NUM_KEYS]; // the readings when it last moved
} sh;
// Three in four of an address's resting keys went half as far as the middle
// one at least, and that one this far (x16)
#define SHIFT_FROM (6 * 16)
#define SHIFT_SLOW (8 * 16)
#define SHIFT_STILL 3
// Scans of one at most, and scans without one after what was none
#define SHIFT_MOST 60
#define SHIFT_NOT 32
// Up to this many counts more or less than the others are noise
#define SHIFT_SAME 2
// Less than this is what lights do (about 25 counts)
#define SHIFT_LIGHTS 32
// A pressed key that came up more than this meanwhile is being let go
#define SHIFT_UP 5
#endif

// Keys pressed now, and whether one was in this frame
bitmap_t matrix_pressed[(NUM_KEYS + 31) / 32];
static bool frame_pressed;
// Rest tracking at the end of a window: the next key (NUM_KEYS = done). A
// few keys a frame, not all in one: their noise takes 64-bit divides
static uint8_t track_next = NUM_KEYS;
#define TRACK_KEYS_PER_FRAME 2
#endif
// Start of the current rest tracking window (ms)
static uint32_t window_start;
// Last time a key was pressed (ms)
static uint32_t last_active;
// Last automatic threshold save (ms), and whether there was one
static uint32_t last_save;
static bool saved_once;
// A bottom-out value grew since the last automatic save
static bool save_pending;

// Frames the boot calibration lets the filter settle before taking the rest
#define MATRIX_CALIBRATION_WARMUP_FRAMES 16

#define MATRIX_REST_STILL_WINDOWS                                              \
  M_DIV_CEIL(MATRIX_REST_STILL_MS, MATRIX_REST_TRACK_INTERVAL)
#define MATRIX_BOOT_HELD_CONFIRM_WINDOWS                                       \
  M_DIV_CEIL(MATRIX_BOOT_HELD_CONFIRM_MS, MATRIX_REST_TRACK_INTERVAL)

_Static_assert(MATRIX_REST_STILL_WINDOWS < 255 &&
                   MATRIX_BOOT_HELD_CONFIRM_WINDOWS < 255,
               "Rest tracking times too long for the window count");

/**
 * @brief Whether the ADC has finished a frame the matrix has not seen yet
 *
 * Takes the frame (the next call returns false until the next frame). Drivers
 * without a frame counter: always true.
 */
static bool matrix_take_frame(void) {
#if defined(ANALOG_HAS_FRAME_COUNT)
  const uint32_t frame = analog_frame_count();
  if (frame == last_frame)
    return false;
  last_frame = frame;
#endif
  return true;
}

#if defined(MATRIX_QUIET_KEYS)
// The filter runs in the loop of matrix_scan_keys (two calls a key are a
// fifth of a quiet key)
#define MATRIX_FILTER_INLINE __attribute__((always_inline)) inline

#else
#define MATRIX_FILTER_INLINE
#endif

#if defined(ANALOG_HAS_SCAN_US)
// What depends on the time a scan takes. (Called at every calibration and
// rest tracking window: the settle may have been learnt meanwhile)
static void matrix_pace(void) {
  uint32_t us = analog_scan_us();
#if defined(MATRIX_FILTER2)
  if (!us)
    us = MATRIX_FILTER2;
#if defined(MATRIX_LIVE) && MATRIX_FILTER2 > 550
#if defined(SA_LIVE_EVEN)
  mt_slow = us > 550;
  mf2_least = MF2_LEAST(us);
#else
  mf2_least = soul_settings->live_off ? MF2_LEAST(us) : MF2_LEAST_FAST;
#endif
#elif !defined(MATRIX_LIVE)
  mf2_least = MF2_LEAST(us);
#endif
#else
  if (!us)
    us = 1000;
#endif
  const uint32_t n = 5600u / us;
  settle_frames = (uint8_t)(n < 8u ? 8u : n > 100u ? 100u : n);
}
#endif

/**
 * @brief Start a key's filter at a reading
 */
static void matrix_filter_seed(uint32_t key, uint16_t raw) {
#if defined(MATRIX_FILTER2)
  mf2_seed(&mf2_key[key], &key_matrix[key].adc_filtered, raw);
  // Slow gain only until the calibration ends
  mf2_key[key].calm = MF2_CALM_OFF;
#else
  key_matrix[key].adc_filtered = raw;
  ema_frac[key] = 0;
  raw_prev[key] = raw_prev2[key] = raw;
#endif
}

#if defined(MATRIX_FILTER2)
/**
 * @brief A key's level for key filter 2, from its noise (counts x10)
 */
MATRIX_COLD static void matrix_level(uint32_t key, uint32_t sd10) {
  mf2_key[key].calm = mf2_calm_noise(sd10, MF2_NOW);
}

/**
 * @brief One new reading of one key through key filter 2, whatever it does
 */
MATRIX_COLD static int32_t matrix_filter2_step(uint32_t i, uint32_t raw16,
                                               uint32_t calm, bool live) {
  key_state_t *const km = &key_matrix[i];
  return mf2_step(&mf2_key[i], &km->adc_filtered, raw16, (int32_t)calm,
                  mf2_shift, &km->adc_rest_value, &noise_floor[i],
                  live ? MF2_LIVE : MF2_NOW);
}

/**
 * @brief One new reading of one key (1/16 counts) through key filter 2
 *
 * Its own function: built into the big key loop it costs more (registers).
 * (Small is as fast here: 59 instructions for a key at rest)
 *
 * @param live A live reading: the average of 4, so half the noise
 */
__attribute__((noinline)) MATRIX_COLD static int32_t
matrix_filter2(uint32_t i, uint32_t raw16, bool live) {
  mf2_key_t *const k = &mf2_key[i];
  const uint32_t calm = live ? mf2_calm_live(k->calm) : k->calm;
  int32_t off;
  if (mf2_rest(k, &key_matrix[i].adc_filtered, raw16, (int32_t)calm, mf2_shift,
               &off))
    return off;
  return matrix_filter2_step(i, raw16, calm, live);
}
#else
/**
 * @brief Throw out a single wild reading before it reaches the filter
 *
 * A reading that continues the key's last two (a straight line, so a key
 * moving at any steady speed) within `MATRIX_SPIKE_DELTA` counts goes
 * through as it is, with no delay. Anything else (one frame far off, in
 * either direction) is replaced by the median of the last three readings: a
 * lone spike or dip never reaches the filter, a real jump gets through one
 * frame later. Costs nothing on a smooth press; on a key that jumps from
 * still to more than `MATRIX_SPIKE_DELTA` counts per frame, one frame.
 *
 * @param key Key index
 * @param raw New reading
 *
 * @return Reading to filter
 */
MATRIX_FILTER_INLINE static uint16_t matrix_spike_gate(uint32_t key,
                                                       uint16_t raw) {
  const int32_t p1 = raw_prev[key], p2 = raw_prev2[key];
  raw_prev2[key] = (uint16_t)p1;
  raw_prev[key] = raw;
  const int32_t off = (int32_t)raw - (2 * p1 - p2);
  if (off <= MATRIX_SPIKE_DELTA && off >= -MATRIX_SPIKE_DELTA)
    return raw;
  // Median of three
  const int32_t lo = M_MIN(p1, p2), hi = M_MAX(p1, p2);
  return (uint16_t)((int32_t)raw < lo ? lo : (int32_t)raw > hi ? hi : raw);
}

/**
 * @brief Run a key's EMA filter on a new reading
 *
 * Fixed point with 4 fractional bits; every step is rounded away from zero
 * (and never past the input), so the filter reaches its input from above and
 * from below (the old integer filter stopped up to 15 counts short when
 * coming from below).
 *
 * @return The new reading minus the new filtered value (ADC counts)
 */
MATRIX_FILTER_INLINE static int32_t matrix_filter(uint32_t key, uint16_t raw) {
  int32_t acc = (int32_t)key_matrix[key].adc_filtered * 16 + ema_frac[key];
  const int32_t err = ((int32_t)raw << 4) - acc;
  const uint32_t mag = (uint32_t)(err < 0 ? -err : err);
  uint32_t step;
#if defined(ANALOG_HAS_FRAME_COUNT)
  if (mag >= (uint32_t)MATRIX_FRAME_EMA_FAST_DELTA << 4)
    // Moving fast: alpha 3/4
    step = mag - (mag >> 2);
  else
    step = (mag + (1u << MATRIX_FRAME_EMA_EXPONENT) - 1) >>
           MATRIX_FRAME_EMA_EXPONENT;
#else
#if defined(MATRIX_LOOP_FAST_DELTA)
  if (mag >= (uint32_t)MATRIX_LOOP_FAST_DELTA << 4)
    // Moving fast (Soul AT32, round 3): alpha 3/4 for this scan
    step = mag - (mag >> 2);
  else
#endif
    step = (mag + (1u << MATRIX_EMA_ALPHA_EXPONENT) - 1) >>
           MATRIX_EMA_ALPHA_EXPONENT;
#endif
  acc += err < 0 ? -(int32_t)step : (int32_t)step;
#if !defined(MATRIX_QUIET_KEYS)
  // (never happens: the step ends at the input at most, and quiet keys count
  // every instruction)
  if (acc < 0)
    acc = 0;
  else if (acc > (int32_t)ADC_MAX_VALUE << 4)
    acc = (int32_t)ADC_MAX_VALUE << 4;
#endif

  const uint16_t filtered = (uint16_t)((acc + 8) >> 4);
  key_matrix[key].adc_filtered = filtered;
  ema_frac[key] = (int8_t)(acc - (int32_t)filtered * 16);
  return (int32_t)raw - filtered;
}
#endif

/**
 * @brief A key's travel at a filtered reading
 */
__attribute__((noinline)) static uint8_t matrix_distance(uint32_t key,
                                                         uint16_t adc) {
  return adc_to_distance(adc, key_matrix[key].adc_rest_value,
                         key_matrix[key].adc_bottom_out_value, curve);
}

/**
 * @brief Move a key's rest value, its bottom-out value with it (same travel)
 */
static void matrix_move_rest(uint32_t key, uint16_t rest) {
  const uint16_t old = key_matrix[key].adc_rest_value;
  const uint16_t bottom = key_matrix[key].adc_bottom_out_value;
  const uint16_t span = bottom > old ? (uint16_t)(bottom - old) : 0;
  key_matrix[key].adc_rest_value = rest;
  key_matrix[key].adc_bottom_out_value =
      (uint16_t)M_MIN((uint32_t)rest + span, ADC_MAX_VALUE);
}

/**
 * @brief Learn a key's bottom-out value from settled readings
 *
 * A reading counts when the key has read settled at least
 * `MATRIX_CALIBRATION_EPSILON` past the bottom-out value for
 * `MATRIX_BOTTOM_OUT_SETTLE_FRAMES` frames (the short overshoot of a slammed
 * key never does). Each press remembers how far past it went. The value only
 * grows once two presses have both gone past it, by half of the smaller of
 * the two: one press with the stem flexed (or anything else odd) can no
 * longer stretch the key's travel for good, and so make it fire deeper than
 * set. A travel that is too short instead (the key reads deeper than it is,
 * the misclick side) is still corrected within a few presses.
 */
static void matrix_learn_bottom_out(uint32_t key, int32_t err) {
  const uint16_t filtered = key_matrix[key].adc_filtered;
  const uint16_t rest = key_matrix[key].adc_rest_value;
  const uint16_t bottom = key_matrix[key].adc_bottom_out_value;
  const uint16_t span = bottom > rest ? (uint16_t)(bottom - rest) : 0;

  if (!bitmap_get(deep_press, key)) {
    // A press starts half way down
    if (filtered > rest + span / 2) {
      bitmap_set(deep_press, key, true);
      bitmap_set(deep_at_bottom, key, false);
      deep_now[key] = 0;
    }
    bottom_settle[key] = 0;
    return;
  }
  if (filtered < rest + span / 4) {
    // The press is over
    bitmap_set(deep_press, key, false);
    bottom_settle[key] = 0;
    const uint16_t now = deep_now[key];
    if (!now) {
      // A press that bottomed out where expected: an earlier deeper one was
      // the odd one out
      if (bitmap_get(deep_at_bottom, key))
        deep_last[key] = 0;
      return;
    }
    const uint16_t last = deep_last[key];
    if (!last) {
      // The first press past the bottom-out value: wait for a second one
      deep_last[key] = now;
      return;
    }
    const uint16_t step = (uint16_t)M_MAX(M_MIN(now, last) >> 1, 1);
    key_matrix[key].adc_bottom_out_value =
        (uint16_t)M_MIN((uint32_t)bottom + step, ADC_MAX_VALUE);
    // Measured from the new value
    deep_last[key] = now > step ? (uint16_t)(now - step) : 0;
    bitmap_set(bottom_learned, key, true);
    save_pending = true;
    return;
  }

  if (filtered + MATRIX_CALIBRATION_EPSILON < bottom ||
      err > MATRIX_BOTTOM_OUT_SETTLE_DELTA ||
      err < -MATRIX_BOTTOM_OUT_SETTLE_DELTA) {
    bottom_settle[key] = 0;
    return;
  }
  if (bottom_settle[key] < SETTLE_FRAMES) {
    bottom_settle[key]++;
    return;
  }
  if (filtered < bottom + MATRIX_CALIBRATION_EPSILON)
    // Settled at the bottom-out value
    bitmap_set(deep_at_bottom, key, true);
  else
    // Settled past it
    deep_now[key] = (uint16_t)M_MAX(deep_now[key], filtered - bottom);
}

#if defined(ANALOG_HAS_REST_HINT)
// Each key against its own rest from the board's set-up (the key finder's
// reading), after the shift every key shares (settle time, supply,
// temperature): sensors on such boards rest further apart than the margin
#define MATRIX_REST_HINT(i) ((int32_t)analog_rest_hint((uint8_t)(i)))
typedef int16_t matrix_rest_d_t;
#else
#define MATRIX_REST_HINT(i) 0
typedef uint16_t matrix_rest_d_t;
#endif

/**
 * @brief Keys held at plug-in: compare every rest value with the median
 *
 * A key whose boot rest value is more than `MATRIX_BOOT_HELD_MARGIN` above
 * the median of all keys was most likely held while the keyboard started: it
 * starts from the median (so it is pressed while still held and has its full
 * travel once let go). Readings at the very ends of the ADC range (keys with
 * no sensor) are left out. With more than `MATRIX_BOOT_HELD_MAX_KEYS` such
 * keys the sensors simply rest at different levels and nothing changes.
 */
MATRIX_COLD ROOM_COLD static void matrix_find_held_keys(void) {
  // Rest values (minus the hint, where there is one), sorted
  matrix_rest_d_t sorted[NUM_KEYS];
  uint32_t n = 0;
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    const uint16_t rest = key_matrix[i].adc_rest_value;
    if (rest < 64 || rest > ADC_MAX_VALUE - 64)
      continue;
    const matrix_rest_d_t d =
        (matrix_rest_d_t)((int32_t)rest - MATRIX_REST_HINT(i));
    // Insertion sort
    uint32_t j = n++;
    while (j > 0 && sorted[j - 1] > d) {
      sorted[j] = sorted[j - 1];
      j--;
    }
    sorted[j] = d;
  }
  if (n < 4)
    return;
  const matrix_rest_d_t median = sorted[n / 2];
#if defined(ANALOG_HAS_REST_HINT)
  // (All of them far under what they were at set-up: that is no measure of a
  // single key any more. Up to round 9 the key slots a board does not have saw
  // to it: they counted as held, and those are more than a few)
  if (median < -MATRIX_BOOT_HELD_MARGIN)
    return;
#endif

  // How many there are, then (if it is a few) each one
  for (uint32_t held = 0, pass = 0; pass < 2; pass++) {
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      const uint16_t rest = key_matrix[i].adc_rest_value;
      const int32_t to = MATRIX_REST_HINT(i) + median;
      if (rest > ADC_MAX_VALUE - 64 || (int32_t)rest <= to + MATRIX_BOOT_HELD_MARGIN)
        continue;
      held++;
      if (pass) {
        key_matrix[i].adc_rest_value = (uint16_t)to;
        key_matrix[i].adc_bottom_out_value = matrix_bottom_out_value(i, (uint16_t)to);
        boot_rest[i] = (uint16_t)to;
        rest_is[i] = REST_HELD | REST_MOVED;
      }
    }
    if (held > MATRIX_BOOT_HELD_MAX_KEYS)
      return;
  }
}

#if defined(MATRIX_MEAN_REST)
static uint32_t matrix_isqrt(uint32_t v) {
  uint32_t r = 0, bit = 1u << 30;
  while (bit > v)
    bit >>= 2;
  while (bit) {
    if (v >= r + bit) {
      v -= r + bit;
      r = (r >> 1) + bit;
    } else {
      r >>= 1;
    }
    bit >>= 2;
  }
  return r;
}

/**
 * @brief Rest at the idle mean: add every key's reading to its window sums
 * (once per frame)
 */
static void matrix_mean_frame(void) {
  const uint32_t n = win_n;
  // (a window has about 155 frames; the sums hold 4,000)
  if (n >= 4000)
    return;
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    if (n == 0)
      win_ref[i] = key_matrix[i].adc_filtered;
    int32_t d = (int32_t)key_matrix[i].adc_filtered * 16 + EMA_FRAC(i) -
                (int32_t)win_ref[i] * 16;
    d = d > 1024 ? 1024 : d < -1024 ? -1024 : d;
    win_sum[i] += d;
    win_sq[i] += (uint32_t)(d * d);
  }
  win_n = (uint16_t)(n + 1);
}

/**
 * @brief Rest at the idle mean: the spread of a key's last window around the
 * mean (x256, counts squared): within the window plus how far its own mean
 * is off
 */
static uint32_t matrix_mean_spread(uint32_t key, int32_t *wmean, int32_t m) {
  const uint32_t n = win_n;
  const int32_t md = win_sum[key] / (int32_t)n;
  const int32_t wm = (int32_t)win_ref[key] * 16 + md;
  const uint32_t e2 = win_sq[key] / n, mm = (uint32_t)(md * md);
  int32_t off = wm - m;
  off = off > 4096 ? 4096 : off < -4096 ? -4096 : off;
  if (wmean)
    *wmean = wm;
  return (e2 > mm ? e2 - mm : 0) + (uint32_t)(off * off);
}

/**
 * @brief Rest at the idle mean: the gate from the spread
 *
 * MATRIX_MEAN_SIGMAS of the spread, or of the sensor noise the key showed
 * while idle (soul_noise, 0.6 of it after the filter) if that is more, never
 * under MATRIX_MEAN_GATE_MIN counts
 */
static void matrix_mean_gate(uint32_t key) {
  uint32_t g = (matrix_isqrt(mean_sq[key]) * MATRIX_MEAN_SIGMAS + 9) / 10;
#if defined(SOUL_SETTINGS_OFFSET)
  // sd x10 of the raw reading x 0.6 x16 / 10
  const uint32_t g_raw = ((uint32_t)soul_noise_sd10(&soul_noise[key]) * 96u *
                              MATRIX_MEAN_SIGMAS +
                          999u) /
                         1000u;
  if (g_raw > g)
    g = g_raw;
#endif
  if (g < MATRIX_MEAN_GATE_MIN * 16u)
    g = MATRIX_MEAN_GATE_MIN * 16u;
  if (g > MATRIX_NOISE_FLOOR_MAX * 16u)
    g = MATRIX_NOISE_FLOOR_MAX * 16u;
  gate16[key] = (uint16_t)g;
}

/**
 * @brief Rest at the idle mean: one still window of a key
 *
 * The mean and the spread: the average of the first still windows, then 1/16
 * of the way each window (rest tracking; a quarter once a whole window sits
 * under the rest; never more than MATRIX_REST_TRACK_UP_LIMIT above the boot
 * rest, as the low-edge tracking).
 *
 * @return Whether the key is ready (its rest is the mean now)
 */
static bool matrix_mean_window(uint32_t key) {
  if ((rest_is[key] & REST_HELD) || win_n == 0) {
    // Held at plug-in: starts again once let go
    mean_n[key] = 0;
    gate16[key] = 0;
    return false;
  }
  const uint32_t c = mean_n[key];
  int32_t wm;
  matrix_mean_spread(key, &wm, 0);
  int32_t m = c ? (int32_t)mean16[key] : wm;
  int32_t div = c < MATRIX_MEAN_AVG_WINDOWS ? (int32_t)c + 1
                                            : MATRIX_MEAN_AVG_WINDOWS;
  if (c >= MATRIX_MEAN_READY_WINDOWS && (int32_t)WINDOW_MAX(key) * 16 < m)
    div = 4;
  const int32_t gap = wm - m;
  int32_t step = gap / div;
  if (!step && gap)
    step = gap > 0 ? 1 : -1;
  m += step;
  // (the limit only stops a rise: a rest already above it, taken some other
  // way, is not pulled down to it)
  int32_t up = ((int32_t)boot_rest[key] + MATRIX_REST_TRACK_UP_LIMIT) * 16;
  const int32_t was = (int32_t)key_matrix[key].adc_rest_value * 16;
  if (up < was)
    up = was;
  m = m > up ? up : m < 0 ? 0 : m;
  mean16[key] = (uint16_t)m;

  const uint32_t v = matrix_mean_spread(key, NULL, m);
  const uint32_t sq = mean_sq[key];
  const uint32_t d = c < MATRIX_MEAN_AVG_WINDOWS ? c + 1 : MATRIX_MEAN_AVG_WINDOWS;
  mean_sq[key] = v >= sq ? sq + (v - sq) / d : sq - (sq - v) / d;
  if (c < 255)
    mean_n[key] = (uint8_t)(c + 1);
  if (c + 1 < MATRIX_MEAN_READY_WINDOWS)
    return false;
  matrix_mean_gate(key);
  matrix_move_rest(key, (uint16_t)((m + 8) >> 4));
  return true;
}

/**
 * @brief Rest at the idle mean: a window of a ready key that was not still
 * (more than MATRIX_REST_STILL_RANGE) but stayed near the mean and was not
 * pressed: noise that grew (a moving lighting effect switched on, USB). The
 * spread only rises from such a window, a quarter of the way: a key whose
 * noise grows past the still range is never left with the gate it had
 */
static void matrix_mean_noisy_window(uint32_t key) {
  const uint16_t lo = WINDOW_MIN(key), hi = WINDOW_MAX(key);
  if (!gate16[key] || win_n == 0 || lo > hi ||
      hi - lo <= MATRIX_REST_STILL_RANGE || bitmap_get(window_pressed, key))
    return;
  const int32_t m = mean16[key], band = 2 * (int32_t)gate16[key] + 16;
  if ((int32_t)hi * 16 > m + band || (int32_t)lo * 16 + band < m)
    // A touch or a press, not noise
    return;
  const uint32_t v = matrix_mean_spread(key, NULL, m);
  if (v > mean_sq[key]) {
    mean_sq[key] += (v - mean_sq[key] + 3) / 4;
    matrix_mean_gate(key);
  }
}
#endif

#if defined(MATRIX_NOISE_FLOOR)
/**
 * @brief Whether a key's filtered reading is inside its noise (at rest)
 *
 * @param in_noise It was at its last reading
 */
__attribute__((noinline)) MATRIX_COLD static bool
matrix_in_noise(uint32_t key, bool in_noise) {
  (void)in_noise;
#if defined(MATRIX_MEAN_REST)
  if (gate16[key])
    return (int32_t)key_matrix[key].adc_filtered * 16 + EMA_FRAC(key) <=
           (int32_t)mean16[key] + gate16[key];
#endif
  uint32_t floor = noise_floor[key];
#if defined(MATRIX_FILTER2)
  // One that goes down for sure (matrix_live_sure) is over what noise there is
  if (intent_state[key].sure)
    return false;
  // A pressed key: a quarter less. One that fired right over its noise and
  // dipped a count back in let go at once and pressed again, the more often
  // the more often it is read (sa_live_test.c), and on a noisy board without
  // live readings too now that the filter keeps up with the key
  // (fw/tests/boards: 1 of 400 presses). (The floor is twice the noise
  // and 2 counts, so a key at rest stays well under this too)
  // Gone into its noise on the way up: a quarter more to come out again. One
  // that was let go and flickered out was a press at a very shallow point
  // (Going up is its speed, or the way its readings still point: the filter is
  // so close behind now that it can stand still for a moment right there)
  if (in_noise &&
      (mf2_key[key].trend < 0 || intent_state[key].speed.last <= -16))
    floor += (floor + 2) / 4;
  // (One that fired for sure inside it: half, as long as it goes down)
  else if (key_matrix[key].is_pressed)
    floor -= mf2_key[key].trend > 8 ? floor / 2 : (floor + 2) / 4;
#endif
  return key_matrix[key].adc_filtered <= key_matrix[key].adc_rest_value + floor;
}
#endif

#if defined(MATRIX_RT_GUARD_SLOW)
/**
 * @brief Whether a key hardly moves: under 16 mm/s, or under what the noise
 * alone makes of a noisy sensor's speed (twice its floor)
 */
static bool matrix_hardly_moves(uint32_t key) {
  const int32_t v = intent_state[key].speed.last;
  const int32_t most = M_MAX(16, 2 * (int32_t)noise_floor[key]);
  return v < most && v > -most;
}
#endif

#if defined(MATRIX_RT_GUARD)
/**
 * @brief Least change of a key's filtered reading (ADC counts) that a Rapid
 * Trigger let-go or re-press needs: MATRIX_RT_GUARD, or the noise's
 * peak-to-peak (twice the gate) on a noisier key
 *
 * Near the top a count is more than a travel unit, so Rapid Trigger 0.06 mm
 * there was inside the noise: a key let go and held at 0.3 mm flipped on
 * noise and finger tremor. Deeper a count is a fraction of a unit and Rapid
 * Trigger decides as before.
 *
 * All of that is for a key that is held. While the key filter sees it move
 * (its lead, matrix_filter2.h) the way that would let go or press again, the
 * noise is known not to be what moves it, and the least change and one count
 * are enough. (By half a count of lead or more: with less, and without the
 * one count, a finger stopped near the top made changes more often)
 */
static uint8_t matrix_rt_guard(uint32_t key) {
  uint32_t g = MATRIX_RT_GUARD;
#if defined(MATRIX_RT_GUARD_SLOW)
  // (Read more often, a finger that shakes at the point and the noise on top
  // meet the distance more often: a key that hardly moves needs more)
  if (matrix_hardly_moves(key))
    g = MATRIX_RT_GUARD_SLOW + noise_floor[key];
#endif
#if defined(MATRIX_FILTER2)
  const int32_t lead = mf2_key[key].lead;
  int32_t least = 8;
#if defined(MATRIX_RT_GUARD_SLOW)
  // (A noisy sensor's own noise makes that much: a finger that stopped let go
  // and pressed again, sa_live_test.c with 3 counts of noise)
  if (mf2_key[key].calm > MF2_LOUD)
    least = 26;
#endif
  if (g == MATRIX_RT_GUARD &&
      (key_matrix[key].is_pressed ? lead < -least : lead > least))
    return MATRIX_RT_GUARD + 1;
#endif
#if defined(MATRIX_MEAN_REST)
  if (gate16[key]) {
    const uint32_t pp = ((uint32_t)gate16[key] * 2u + 15u) >> 4;
    return (uint8_t)M_MIN(M_MAX(g, pp), 255u);
  }
#endif
#if defined(MATRIX_NOISE_FLOOR)
  g = M_MAX(g, noise_floor[key]);
#endif
  return (uint8_t)M_MIN(g, 255u);
}
#endif

/**
 * @brief How far back over its actuation point a pressed key lets go: 6 units,
 * at most half the point. (As in matrix_rt_guard, a key that hardly moves
 * needs a little more on a board with MATRIX_RT_GUARD_SLOW: 9)
 */
static inline uint32_t matrix_hysteresis(uint32_t key, uint32_t ap) {
  uint32_t h = 6;
#if defined(MATRIX_RT_GUARD_SLOW)
  if (matrix_hardly_moves(key))
    h = 9;
#else
  (void)key;
#endif
  return M_MIN(h, ap / 2);
}

#if defined(MATRIX_BOTTOM_CAPTURE_MS)
MATRIX_COLD void matrix_bottom_capture(uint32_t op) {
  if (op == MATRIX_CAPTURE_READ && capture == CAPTURE_ON) {
    capture = CAPTURE_READ;
    return;
  }
  if (capture != CAPTURE_OFF) {
    // (read again before any key was pressed: the check goes on)
    bool on = op == MATRIX_CAPTURE_READ;
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      const uint32_t was =
          M_MIN((uint32_t)key_matrix[i].adc_rest_value + capture_span[i],
                (uint32_t)ADC_MAX_VALUE);
      if (key_matrix[i].adc_bottom_out_value == was)
        continue;
      if (op == MATRIX_CAPTURE_READ) {
        bottom_learned[i / 32] |= 1u << (i % 32);
        save_pending = true;
        on = false;
        // The learner starts again from the new value
        deep_last[i] = 0;
      } else
        key_matrix[i].adc_bottom_out_value = (uint16_t)was;
    }
    if (!on)
      capture = CAPTURE_OFF;
  }
  if (op != MATRIX_CAPTURE_START)
    return;
  capture = CAPTURE_ON;
  capture_start = timer_read();
  memset(capture_deep, 0, sizeof(capture_deep));
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    const uint16_t rest = key_matrix[i].adc_rest_value;
    const uint16_t bottom = key_matrix[i].adc_bottom_out_value;
    capture_span[i] = bottom > rest ? (uint16_t)(bottom - rest) : 0;
  }
}

/**
 * @brief "Check my keys": a key's deepest settled reading becomes its
 * bottom-out value, lower than before or higher
 *
 * Settled: the raw reading within MATRIX_BOTTOM_OUT_SETTLE_DELTA of the
 * filtered one for MATRIX_BOTTOM_OUT_SETTLE_FRAMES frames (a slam's short
 * overshoot never is), and between 60 % and 200 % of the travel the key had
 * when the check started. The deepest of the check counts, so a press that
 * stops short after a full one changes nothing.
 */
static void matrix_capture_bottom(uint32_t key, int32_t err) {
  const uint16_t rest = key_matrix[key].adc_rest_value;
  const uint16_t f = key_matrix[key].adc_filtered;
  const uint32_t d = f > rest ? (uint32_t)(f - rest) : 0;
  const uint32_t span = capture_span[key];
  if ((rest_is[key] & REST_HELD) || d < MATRIX_MIN_SAVED_THRESHOLD ||
      d < span * 6u / 10u || d > span * 2u ||
      err > MATRIX_BOTTOM_OUT_SETTLE_DELTA ||
      err < -MATRIX_BOTTOM_OUT_SETTLE_DELTA) {
    capture_settle[key] = 0;
    return;
  }
  if (capture_settle[key] < SETTLE_FRAMES) {
    capture_settle[key]++;
    return;
  }
  if (d <= capture_deep[key])
    return;
  capture_deep[key] = (uint16_t)d;
  // (rest + d is the filtered reading: never past the ADC's range)
  key_matrix[key].adc_bottom_out_value = f;
}
#endif

/**
 * @brief Keys worked on every frame: the ones the board has
 *
 * The others read a flat 0 for good and never press (r6: the MAD Light 60
 * HE has 61 of its build's 110 key slots; they were about 40 % of a frame)
 */
static inline uint32_t matrix_keys(void) {
#if defined(ANALOG_HAS_KEY_COUNT)
  return M_MIN((uint32_t)NUM_KEYS, analog_num_keys());
#else
  return NUM_KEYS;
#endif
}

#if defined(MATRIX_COMMON_MODE) && defined(MATRIX_QUIET_KEYS)
/**
 * @brief A key that a finger pressed is back up more than half way from the
 * deepest it was: let go, all but what a shift may have left
 *
 * @param is rest_is[key]
 * @return ... from now on
 */
MATRIX_COLD static uint8_t matrix_own_press(uint32_t key, uint32_t at,
                                            uint32_t is) {
  const int32_t rest = key_matrix[key].adc_rest_value;
  if (at > stuck_at[key])
    stuck_at[key] = (uint16_t)at;
  if (((int32_t)at - rest) * 2 >= stuck_at[key] - rest)
    return (uint8_t)(is & ~REST_GOES);
  // (Twice in a row: the first may be the start of a shift)
  return (uint8_t)(is & REST_GOES ? is & ~(REST_OWN | REST_GOES)
                                  : is | REST_GOES);
}
#endif

/**
 * @brief Rest tracking for one key at the end of a window
 */
MATRIX_COLD static void matrix_track_rest(uint32_t key) {
  const uint16_t lo = WINDOW_MIN(key), hi = WINDOW_MAX(key);
  if (lo > hi)
    // No frame in this window
    return;
#if defined(MATRIX_REST_PAUSE)
  if (bitmap_get(window_pressed, key))
    windows_since_press[key] = 0;
  else if (windows_since_press[key] < 255)
    windows_since_press[key]++;
#endif
  const uint16_t rest = key_matrix[key].adc_rest_value;
  const bool down = bitmap_get(window_pressed, key);
  const bool near = !down && matrix_distance(key, hi) <
                                 MATRIX_REST_TRACK_MAX_DISTANCE;
#if defined(MATRIX_COMMON_MODE) && defined(MATRIX_QUIET_KEYS)
  // What a shared movement may have done to this key alone: half of it
  const int32_t share = (cm16 < 0 ? -cm16 : cm16) >> 5;
  uint8_t is = rest_is[key];
  // (While most keys are off: wait for matrix_common_lost)
  if (!lost_by) {
    const bool jump = cm_step > MATRIX_JUMP * 16;
    // Further down than what a shared movement may have done to it
    const bool far = lo > rest + share + 8;
    if (jump)
      is |= REST_MOVED;
    if (!down) {
      if (!jump) {
        is &= ~(REST_OWN | REST_GOES);
        // Seen at its rest: an ordinary key
        if (near && !cm_settle)
          is = 0;
      }
    } else if (is & REST_OWN) {
      if (!jump)
        is = matrix_own_press(key, lo, is);
    } else if (!jump && (far ? !is || (is & REST_GOES)
                             : (is & (REST_GOES | REST_MOVED)) == REST_GOES)) {
      stuck_at[key] = hi;
      is = matrix_own_press(key, lo, (is & ~REST_GOES) | REST_OWN);
    } else {
      // (Let go while every sensor moved: what is left is its share of that)
      if (!jump)
        is &= ~REST_GOES;
      if ((uint32_t)(hi - lo) > MATRIX_STUCK_RANGE + cm_step / 8 &&
          key_matrix[key].adc_filtered * 2 > lo + hi)
        // Further than what the others did, or may have left of it (up to
        // twice cm_step, which is measured from a mark that comes after. Hands
        // lifted off most of the keys at once: a key that nobody touched
        // looked pressed by a finger, for good)
        is |= REST_GOES;
    }
    rest_is[key] = is;
  } else if (hi < rest)
    // Nobody sees a shared movement then, and what one did to this key would
    // be a press once the hands have gone
    return;
  if (is & REST_OWN)
    return;
#else
  if (near)
    // Let go: from now on an ordinary key
    rest_is[key] = 0;
  const uint8_t is = rest_is[key];
#endif
  const bool held = is & REST_HELD;
  // A key held at plug-in counts as still while it does not move, pressed or
  // not: it may be resting there after all
#if defined(MATRIX_COMMON_MODE) && defined(MATRIX_QUIET_KEYS)
  // (Less than half way by its reading. A key off its rest is read more often
  // and followed faster: its noise is wider)
  const bool shallow =
      (int32_t)(hi - rest) * 2 < key_matrix[key].adc_bottom_out_value - rest;
  const int32_t range =
      shallow && !near ? 2 * MATRIX_REST_STILL_RANGE : MATRIX_REST_STILL_RANGE;
#else
  const int32_t range = MATRIX_REST_STILL_RANGE;
#endif
  const bool still = hi - lo <= range && (held || near);
#if defined(MATRIX_COMMON_MODE) && defined(MATRIX_QUIET_KEYS)
  if (!still) {
    // After the rests moved, or with a shared movement now: a key that no
    // finger was seen to press, and that stands part of the way down in one
    // place for MATRIX_STUCK_WINDOWS, rests there. Its share of the shift was
    // not the others' (or came with a hand on it). One place, not one reading:
    // a key that looks pressed is read all the time and followed fast, and its
    // noise is a few times that of a key at rest
    // (Round 9: up to 3.1.1 any key, in the minute after a start or a shift. A
    // W held steady was let go at 25 s)
    const int32_t mid = (lo + hi) / 2, off = mid - stuck_at[key];
    if (hi - lo > MATRIX_STUCK_RANGE || !shallow ||
        !(is || hi < rest + share)) {
      still_windows[key] = 0;
    } else if (!still_windows[key] || off > MATRIX_STUCK_NEAR ||
               off < -MATRIX_STUCK_NEAR) {
      stuck_at[key] = (uint16_t)mid;
      still_windows[key] = 1;
    } else if (++still_windows[key] >= MATRIX_STUCK_WINDOWS) {
      matrix_move_rest(key, (uint16_t)mid);
      boot_rest[key] = (uint16_t)mid;
      still_windows[key] = 0;
    } else {
      // (The common movement goes on settling for a while)
      stuck_at[key] = (uint16_t)(stuck_at[key] + (off > 0) - (off < 0));
    }
    return;
  }
  // (The time at rest before it does not count for that)
  if (still_windows[key] < (held ? 255 : 50))
    still_windows[key]++;
#else
  if (!still) {
    still_windows[key] = 0;
    return;
  }
  if (still_windows[key] < 255)
    still_windows[key]++;
#endif

  if (held) {
#if defined(MATRIX_COMMON_MODE) && defined(MATRIX_QUIET_KEYS)
    // (The rests have just moved: at once, and not let go before)
    const bool settle = cm_settle && lo < rest + MATRIX_REBASE_LEFT &&
                        (cm_was_lost || !bitmap_get(window_pressed, key));
    if (settle && lo <= rest + MATRIX_REST_TRACK_MARGIN)
      return;
#else
    const bool settle = false;
#endif
    // (One that is far down is a finger: Del or F2 held while the PC starts.
    // Up to 3.1.1 it was let go after 3 s too)
    if ((settle || still_windows[key] >= (lo < rest + MATRIX_BOOT_HELD_FAR
                                              ? MATRIX_BOOT_HELD_CONFIRM_WINDOWS
                                              : MATRIX_STUCK_WINDOWS)) &&
        lo > rest + MATRIX_REST_TRACK_MARGIN) {
      // Still there after all this time: that is where this key rests
      matrix_move_rest(key, lo);
      boot_rest[key] = lo;
      rest_is[key] = is & REST_MOVED;
      return;
    }
  }
  if (still_windows[key] < MATRIX_REST_STILL_WINDOWS)
    return;
#if defined(MATRIX_MEAN_REST)
#if defined(MATRIX_REST_PAUSE)
  // A finger hovering on the key after a Rapid Trigger let-go is not its
  // rest either (see below): no window above the rest goes into the mean
  // while the key is in a press
  if (lo > rest + MATRIX_REST_TRACK_MARGIN && bitmap_get(window_active, key) &&
      windows_since_press[key] < MATRIX_REST_ACTIVE_HOLD_WINDOWS) {
    still_windows[key] = 0;
    return;
  }
#endif
  if (matrix_mean_window(key))
    // The rest is the idle mean (2.10), not the low edge below
    return;
#endif

  if (lo > rest + MATRIX_REST_TRACK_MARGIN) {
#if defined(MATRIX_COMMON_MODE) && defined(MATRIX_QUIET_KEYS)
    // (Waiting for its 3 s: the next line started them again every time for
    // a key that reads as pressed)
    if (held && shallow)
      return;
#endif
    // Not while the key is in a press: a finger hovering on it after a Rapid
    // Trigger let-go is not where it rests, and taking it as rest made the
    // key less sensitive the longer you played (2.10, Leiifa's "pause drift
    // during active RT"). Only for so long after the last press, so a key
    // whose rest really moved cannot keep itself from ever following it.
#if defined(MATRIX_REST_PAUSE)
    if (bitmap_get(window_active, key) &&
        windows_since_press[key] < MATRIX_REST_ACTIVE_HOLD_WINDOWS) {
      still_windows[key] = 0;
      return;
    }
#endif
    // Up, 1 count at a time and only a little above the boot value
    if (rest < boot_rest[key] + MATRIX_REST_TRACK_UP_LIMIT)
      matrix_move_rest(key, rest + 1);
  } else if (hi < rest) {
    // Down: 1 count, or a quarter of the way after a large drop. No limit:
    // a still key reading below its rest means the rest is too high (a key
    // held at plug-in and taken as resting there, then let go), and every
    // count too high is travel the key loses
    const uint16_t step = (uint16_t)M_MAX((rest - hi) >> 2, 1);
    matrix_move_rest(key, (uint16_t)(rest - step));
  }
}

/**
 * @brief Save the learned bottom-out thresholds once the keyboard is idle
 *
 * The same values (bottom-out minus rest) as the save threshold command
 * writes, for the keys that have learned theirs; at most every
 * `MATRIX_SAVE_MIN_INTERVAL` and only after no key has been pressed for
 * `MATRIX_INACTIVITY_TIMEOUT`, and only when a threshold changed by at least
 * `MATRIX_SAVE_MIN_CHANGE`.
 */
MATRIX_COLD static void matrix_autosave(uint32_t now) {
#if defined(MATRIX_BOTTOM_CAPTURE_MS)
  if (capture)
    return;
#endif
  if (!save_pending || now - last_active < MATRIX_INACTIVITY_TIMEOUT ||
      (saved_once && now - last_save < MATRIX_SAVE_MIN_INTERVAL))
    return;
  save_pending = false;

  uint16_t bottom_out_threshold[NUM_KEYS];
  bool changed = false;
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    bottom_out_threshold[i] = eeconfig->bottom_out_threshold[i];
    const uint16_t rest = key_matrix[i].adc_rest_value;
    const uint16_t bottom = key_matrix[i].adc_bottom_out_value;
    if (!bitmap_get(bottom_learned, i) || bottom <= rest)
      continue;
    const uint16_t learned = bottom - rest;
    const uint16_t saved = bottom_out_threshold[i];
    if (learned >= saved + MATRIX_SAVE_MIN_CHANGE ||
        learned + MATRIX_SAVE_MIN_CHANGE <= saved) {
      bottom_out_threshold[i] = learned;
      changed = true;
    }
  }
  if (changed && EECONFIG_WRITE(bottom_out_threshold, bottom_out_threshold)) {
    last_save = now;
    saved_once = true;
  }
}

#if defined(MATRIX_QUIET_KEYS)
#if defined(MATRIX_COMMON_MODE)
__attribute__((noinline)) static uint16_t matrix_plus(int32_t by, uint32_t v) {
  by += (int32_t)v;
  return (uint16_t)(by < 0 ? 0 : by > ADC_MAX_VALUE ? ADC_MAX_VALUE : by);
}

/**
 * @brief A key's rest moves by `by` counts, and all that is known of it too
 * (matrix_rebase)
 *
 * @param more ... and its rest by this much more
 */
MATRIX_COLD static void matrix_rebase_key(uint32_t i, int32_t by, uint32_t more,
                                          bool lost) {
  key_state_t *const km = &key_matrix[i];
  intent_state_t *const st = &intent_state[i];
  if (km->adc_rest_value < 64)
    return;
  matrix_move_rest(i, matrix_plus(by + (int32_t)more, km->adc_rest_value));
  boot_rest[i] = km->adc_rest_value;
  uint32_t f = matrix_plus(by, km->adc_filtered);
  if (lost)
    f = (uint32_t)M_MAX(0, (int32_t)matrix_analog_read((uint8_t)i) - cm16 / 16);
  if (lost || more) {
    rt_ext_adc[i] = st->ext_adc = (uint16_t)f;
    const uint8_t d =
        soul_dead_zone(SOUL_KEY(i), matrix_distance(i, (uint16_t)f));
    km->extremum = d;
    st->extremum = d;
  } else {
    rt_ext_adc[i] = matrix_plus(by, rt_ext_adc[i]);
    st->ext_adc = matrix_plus(by, st->ext_adc);
  }
  km->adc_filtered = (uint16_t)f;
#if defined(MATRIX_FILTER2)
  mf2_key[i].last = f << 20 | f << 4;
#else
  raw_prev[i] = raw_prev2[i] = (uint16_t)f;
#endif
  WINDOW_MIN(i) = UINT16_MAX;
  WINDOW_MAX(i) = 0;
  quiet[i].adc = M_MAX(quiet[i].adc, QUIET_TURN);
  // No two sensors move quite the same: a key takes what is left of it as
  // its rest as soon as it is still (a finger resting on it: back down once
  // it has gone). One that is pressed that little is as a key held at
  // plug-in: only after 3 s without moving, unless they all looked pressed
  // (and not at all while the finger that pressed it is on it)
  stuck_at[i] = matrix_plus(by, stuck_at[i]);
  rest_is[i] = matrix_own_press(i, f, (rest_is[i] & REST_OWN) | REST_GOES) |
               REST_MOVED;
  if (!(rest_is[i] & REST_OWN) &&
      (!km->is_pressed ||
       (int32_t)f < (int32_t)km->adc_rest_value + MATRIX_REBASE_LEFT)) {
    rest_is[i] = REST_HELD | REST_MOVED;
    still_windows[i] = 0;
  }
}

/**
 * @brief Every key's rest moves by `by` counts
 *
 * Not lost: `by` is taken out of the common movement and every reading worked
 * on so far moves with the rests, so no key's travel changes. A supply that
 * settled somewhere else after the calibration (the lights came on, USB went
 * up) becomes the new normal, with all the room for the next change. It also
 * stops the slow creep of the two against each other: the rests sit at the
 * low edge of the noise and the common movement is measured from them, so
 * over hours one went down and the other up, to its end.
 *
 * Lost (matrix_common_lost): the common movement has not seen it. The keys go
 * on from their newest reading, and one that is down stays down.
 */
MATRIX_COLD static void matrix_rebase(int32_t by, bool lost) {
  if (!lost)
    cm16 -= by * 16;
  // (To matrix_track_rest it is as if the common movement had just jumped)
  cm_ref = cm16 - MATRIX_REBASE_LEFT * 16;
#if defined(MATRIX_LIVE)
  live16 = cm16;
#if !defined(MATRIX_NO_COL_STEP)
  for (uint32_t c = 0; c < ANALOG_MAX_COLUMNS; c++)
    col_usual[c] = COL_USUAL_NEW;
#endif
#endif
#if defined(MATRIX_SHIFTS)
  sh.from = cm16;
#endif
  cm_far = 0;
  lost_by = 0;
  cm_was_lost = lost;
  cm_settle = MATRIX_REBASE_SETTLE;
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    matrix_rebase_key(i, by, 0, lost);
}
#endif

/**
 * @brief Rest tracking and the automatic threshold save, once per frame
 *
 * The windows' lowest and highest readings are kept in matrix_scan_keys
 */
MATRIX_COLD static void matrix_track(uint32_t now) {
  matrix_curve_check();
  if (frame_pressed)
    last_active = now;
  frame_pressed = false;
#if defined(MATRIX_BOTTOM_CAPTURE_MS)
  if (capture && now - capture_start >= MATRIX_BOTTOM_CAPTURE_MS)
    matrix_bottom_capture(MATRIX_CAPTURE_STOP);
#endif
  const uint32_t keys = matrix_keys();
  if (track_next >= keys && now - window_start >= MATRIX_REST_TRACK_INTERVAL) {
    window_start = now;
#if defined(ANALOG_HAS_SCAN_US)
    matrix_pace();
#endif
    track_next = 0;
#if defined(MATRIX_COMMON_MODE)
    cm_settle -= cm_settle != 0;
    const int32_t step = cm16 - cm_ref;
    cm_ref += step / 2;
    cm_step = (uint32_t)(step < 0 ? -step : step);
    if (cm16 < MATRIX_REBASE_AT * 16 && cm16 > -MATRIX_REBASE_AT * 16)
      cm_far = 0;
    else if (++cm_far >= MATRIX_REBASE_WINDOWS)
      matrix_rebase(cm16 / 16, false);
#endif
  }
  for (uint32_t n = 0; n < TRACK_KEYS_PER_FRAME && track_next < keys; n++) {
    const uint32_t i = track_next++;
    // The key's noise (see matrix_track below)
    const uint32_t sd10 =
        SOUL_NOISE_MEASURED(i) ? soul_noise_sd10(&soul_noise[i]) : 0u;
    const uint32_t f = sd10 * 12u / 100u + MATRIX_NOISE_FLOOR;
#if defined(MATRIX_FILTER2)
    // (and with it how far a trend counts as a finger, matrix_filter2.h)
    if (sd10 && soul_noise[i].n >= 200)
      matrix_level(i, sd10);
#endif
    if (f > noise_floor[i])
      noise_floor[i] = (uint8_t)M_MIN(f, MATRIX_NOISE_FLOOR_MAX);
#if defined(MATRIX_REST_PAUSE)
    // (a quiet key's state is the same in the whole window)
    if (key_matrix[i].key_dir != KEY_DIR_INACTIVE ||
        intent_state[i].phase != INTENT_IDLE)
      bitmap_set(window_active, i, true);
#endif
    matrix_track_rest(i);
    WINDOW_MIN(i) = UINT16_MAX;
    WINDOW_MAX(i) = 0;
    bitmap_set(window_pressed, i, false);
#if defined(MATRIX_REST_PAUSE)
    bitmap_set(window_active, i, false);
#endif
#if defined(MATRIX_COMMON_MODE)
    cm_used = 0;
#endif
    // Its rest or its noise may have changed, and its range is made of them
    quiet[i].adc = M_MAX(quiet[i].adc, QUIET_TURN);
  }
  matrix_autosave(now);
}
#else
/**
 * @brief Rest tracking and the automatic threshold save, once per frame
 */
static void matrix_track(uint32_t now) {
  matrix_curve_check();
  bool any_pressed = false;
  const uint32_t keys = matrix_keys();
  for (uint32_t i = 0; i < keys; i++) {
    const uint16_t filtered = key_matrix[i].adc_filtered;
    if (filtered < WINDOW_MIN(i))
      WINDOW_MIN(i) = filtered;
    if (filtered > WINDOW_MAX(i))
      WINDOW_MAX(i) = filtered;
    if (key_matrix[i].is_pressed) {
      bitmap_set(window_pressed, i, true);
      any_pressed = true;
    }
#if defined(MATRIX_REST_PAUSE)
    if (key_matrix[i].key_dir != KEY_DIR_INACTIVE
#if defined(SOUL_SETTINGS_OFFSET)
        || intent_state[i].phase != INTENT_IDLE
#endif
    )
      bitmap_set(window_active, i, true);
#endif
  }
  if (any_pressed)
    last_active = now;
#if defined(MATRIX_MEAN_REST)
  matrix_mean_frame();
#endif
#if defined(MATRIX_BOTTOM_CAPTURE_MS)
  if (capture && now - capture_start >= MATRIX_BOTTOM_CAPTURE_MS)
    matrix_bottom_capture(MATRIX_CAPTURE_STOP);
#endif

  if (now - window_start >= MATRIX_REST_TRACK_INTERVAL) {
    window_start = now;
    for (uint32_t i = 0; i < keys; i++) {
#if defined(MATRIX_NOISE_FLOOR) && defined(SOUL_SETTINGS_OFFSET)
      // The noise measured at rest since (raw readings, standard deviation
      // x10): the filtered reading wanders about 1.2 of it above its rest
      // over hours (the filter takes ~1/5 of white noise; rest is its low
      // edge). The floor only grows.
      const uint32_t sd10 =
          SOUL_NOISE_MEASURED(i) ? soul_noise_sd10(&soul_noise[i]) : 0u;
      const uint32_t f = sd10 * 12u / 100u + MATRIX_NOISE_FLOOR;
#if defined(MATRIX_FILTER2)
      if (sd10 && soul_noise[i].n >= 200)
        matrix_level(i, sd10);
#endif
      if (f > noise_floor[i])
        noise_floor[i] = (uint8_t)M_MIN(f, MATRIX_NOISE_FLOOR_MAX);
#endif
#if defined(MATRIX_MEAN_REST)
      matrix_mean_noisy_window(i);
#endif
      matrix_track_rest(i);
      WINDOW_MIN(i) = UINT16_MAX;
      WINDOW_MAX(i) = 0;
      bitmap_set(window_pressed, i, false);
#if defined(MATRIX_REST_PAUSE)
      bitmap_set(window_active, i, false);
#endif
#if defined(MATRIX_MEAN_REST)
      win_sum[i] = 0;
      win_sq[i] = 0;
#endif
    }
#if defined(MATRIX_MEAN_REST)
    win_n = 0;
#endif
  }
  matrix_autosave(now);
}
#endif

static void matrix_columns_init(void);
#if defined(ANALOG_HAS_COLUMN_HOOK)
static uint8_t col_count; // (below, with the column work)
#endif

void matrix_init(void) { matrix_recalibrate(false); }

#if defined(MATRIX_NOISE_FLOOR)
// The calibration goes by this many parts of its time
#define MATRIX_CALIBRATION_PARTS 4

/**
 * @brief The end of a part of the calibration: each key's lowest and highest
 * reading so far (adc_rest_value and boot_rest until it is over)
 *
 * One part that was far noisier than the others is left out: a knock on the
 * desk is not the key's noise (round 9: 3 readings 16 counts up made a floor of
 * 1 one of 11, for as long as the keyboard was on, and light presses were not
 * seen). Only one (deep_now, which has nothing to do yet): what comes again is
 * noise
 */
MATRIX_COLD ROOM_COLD static void matrix_calibration_part(void) {
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    int32_t lo = WINDOW_MIN(i), hi = WINDOW_MAX(i);
    const int32_t rest = key_matrix[i].adc_rest_value, top = boot_rest[i];
    const int32_t band = hi - lo, was = top - rest;
    if (band < 0)
      continue;
    WINDOW_MIN(i) = UINT16_MAX;
    WINDOW_MAX(i) = 0;
    if (was >= 0) {
      const bool noisier = band > was * 2 + 3;
      if (!deep_now[i] && (noisier || was > band * 2 + 3)) {
        deep_now[i] = 1; // (one was left out)
        if (noisier)
          lo = rest, hi = top;
      } else {
        lo = M_MIN(lo, rest);
        hi = M_MAX(hi, top);
      }
    }
    key_matrix[i].adc_rest_value = (uint16_t)lo;
    boot_rest[i] = (uint16_t)hi;
  }
}
#endif

MATRIX_COLD ROOM_COLD void matrix_recalibrate(bool reset_bottom_out_threshold) {
#if defined(ANALOG_HAS_COLUMN_HOOK)
  // The calibration calls analog_task: no column work from its walks
  // (matrix_columns_init below starts it again)
  col_count = 0;
#endif
  matrix_curve_load();
#if defined(MATRIX_BOTTOM_CAPTURE_MS)
  // (every bottom starts again from the saved ones below)
  capture = CAPTURE_OFF;
#endif
  if (reset_bottom_out_threshold) {
    uint16_t bottom_out_threshold[NUM_KEYS] = {0};
    EECONFIG_WRITE(bottom_out_threshold, bottom_out_threshold);
  }

  memset(key_matrix, 0, sizeof(key_matrix));
  memset(window_pressed, 0, sizeof(window_pressed));
  memset(bottom_learned, 0, sizeof(bottom_learned));
  memset(deep_press, 0, sizeof(deep_press));
#if defined(MATRIX_REST_PAUSE)
  memset(window_active, 0, sizeof(window_active));
#endif
  // Every rest value starts at the top of the ADC range and only comes down,
  // so a sensor resting higher than a fixed guess can never look pressed
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    key_matrix[i].adc_filtered = ADC_MAX_VALUE;
    EMA_FRAC(i) = 0;
    key_matrix[i].adc_rest_value = ADC_MAX_VALUE;
    key_matrix[i].adc_bottom_out_value = ADC_MAX_VALUE;
    WINDOW_MIN(i) = UINT16_MAX;
    WINDOW_MAX(i) = 0;
    still_windows[i] = 0;
    bottom_settle[i] = 0;
#if defined(MATRIX_REST_PAUSE)
    windows_since_press[i] = 0;
#endif
    rest_is[i] = 0;
    deep_now[i] = deep_last[i] = 0;
#if defined(MATRIX_NOISE_FLOOR)
    boot_rest[i] = 0;
#endif
#if defined(MATRIX_QUIET_KEYS)
    quiet[i].adc = QUIET_AWAKE;
#endif
#if defined(MATRIX_MEAN_REST)
    // The low-edge rest of the calibration until measured again
    mean_n[i] = 0;
    gate16[i] = 0;
    win_sum[i] = 0;
    win_sq[i] = 0;
#endif
  }
#if defined(MATRIX_MEAN_REST)
  win_n = 0;
#endif

#if defined(MATRIX_COMMON_MODE)
  cm16 = 0;
  cm_n = 0;
#if defined(MATRIX_SHIFTS)
  memset(&sh, 0, sizeof(sh));
#endif
#endif
#if defined(MATRIX_QUIET_KEYS)
#if defined(MATRIX_COMMON_MODE)
  cm_far = cm_settle = 0;
  cm_ref = cm_step = 0;
  lost_ms = timer_read();
  lost_by = 0;
  memset(cm_count, 0, sizeof(cm_count));
  cm_under = cm_used = 0;
#endif
  track_next = NUM_KEYS;
  memset(matrix_pressed, 0, sizeof(matrix_pressed));
#endif
#if defined(MATRIX_LIVE)
#if defined(MATRIX_COMMON_MODE)
  memset(col_usual, 0, sizeof(col_usual));
#endif
  live_n = 0;
  analog_live_set(live_key, 0, 1);
#endif
  // We only calibrate the rest value: the lowest filtered value once the
  // filter has settled, the low edge of the noise (rest tracking keeps it
  // there). The bottom-out value will be updated during the scan process.
  uint32_t frames = 0;
  matrix_take_frame();
#if defined(ANALOG_HAS_SCAN_US)
  matrix_pace();
#endif
  const uint32_t calibration_start = timer_read();
#if defined(MATRIX_NOISE_FLOOR)
  uint32_t part = MATRIX_CALIBRATION_DURATION / MATRIX_CALIBRATION_PARTS;
#endif
  while (timer_elapsed(calibration_start) < MATRIX_CALIBRATION_DURATION) {
    // Run the analog task to possibly update the ADC values
    analog_task();
    if (!matrix_take_frame())
      continue;

    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      const uint16_t raw = matrix_analog_read(i);
      if (frames == 0)
        // The filter starts at the first reading instead of far away
        matrix_filter_seed(i, raw);
      else
#if defined(MATRIX_FILTER2)
      {
        matrix_filter2(i, (uint32_t)raw << 4, false);
        // (the largest trend waits in noise_floor, which is worked out below)
        const int32_t trend = mf2_key[i].trend;
        const uint8_t t = (uint8_t)(trend < 0 ? -trend : trend);
        if (frames < MATRIX_CALIBRATION_WARMUP_FRAMES)
          noise_floor[i] = 0;
        else if (t > noise_floor[i])
          noise_floor[i] = t;
      }
#else
        matrix_filter(i, matrix_spike_gate(i, raw));
#endif

      if (frames < MATRIX_CALIBRATION_WARMUP_FRAMES)
        continue;
      const uint16_t f = key_matrix[i].adc_filtered;
#if defined(MATRIX_NOISE_FLOOR)
      if (f < WINDOW_MIN(i))
        WINDOW_MIN(i) = f;
      if (f > WINDOW_MAX(i))
        WINDOW_MAX(i) = f;
#else
      if (f < key_matrix[i].adc_rest_value)
        key_matrix[i].adc_rest_value = f;
#endif
    }
    frames++;
#if defined(MATRIX_NOISE_FLOOR)
    if (timer_elapsed(calibration_start) >= part) {
      part += MATRIX_CALIBRATION_DURATION / MATRIX_CALIBRATION_PARTS;
      matrix_calibration_part();
    }
#endif
  }
#if defined(MATRIX_NOISE_FLOOR)
  matrix_calibration_part();
#endif

#if defined(ANALOG_HAS_SCAN_US)
  matrix_pace();
#endif
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
#if defined(MATRIX_FILTER2)
    // Half the largest trend stands for the noise x10 (mf2_calm_boot)
    uint32_t sd10 = (noise_floor[i] + 1u) / 2u;
#if defined(MATRIX_NOISE_FLOOR) && defined(SOUL_SETTINGS_OFFSET)
    // At least 3.2 counts until its noise has been measured, 1 to 2 seconds
    // from now: it may have been quieter just now than it is (lights that are
    // still off), and a level that is too low makes presses of noise
    if (SOUL_NOISE_MEASURED(i) && sd10 < 32u)
      sd10 = 32;
#endif
    matrix_level(i, sd10);
#endif
#if defined(MATRIX_NOISE_FLOOR)
    // (Where it stands now counts, whatever was left out)
    const uint16_t f = key_matrix[i].adc_filtered;
    if (f < key_matrix[i].adc_rest_value)
      key_matrix[i].adc_rest_value = f;
    const uint32_t band = M_MAX(f, boot_rest[i]) - key_matrix[i].adc_rest_value;
    noise_floor[i] =
        (uint8_t)M_MIN(band * 2 + MATRIX_NOISE_FLOOR, MATRIX_NOISE_FLOOR_MAX);
    deep_now[i] = 0;
#endif
    boot_rest[i] = key_matrix[i].adc_rest_value;
    key_matrix[i].adc_bottom_out_value =
        matrix_bottom_out_value(i, key_matrix[i].adc_rest_value);
  }
  matrix_find_held_keys();

  // The scan starts from a fresh frame, with clean tracking and save timers
  matrix_take_frame();
  matrix_columns_init();
  const uint32_t now = timer_read();
  window_start = now;
  last_active = now;
  save_pending = false;
  soul_rest_restart();
}

#if defined(SOUL_SETTINGS_OFFSET)
// A key of the frame being worked on was pressed or moving down fast (Lowest
// point mode holds its save back while playing)
static bool frame_lp_active;
// Live learning (2.10), for the frame: the profile's trim, and nothing is
// learned (locked)
#if SOUL_LIVE
static int8_t frame_lp_trim;
#endif
static bool frame_lp_frozen;
// 4.0: every setting adjusts itself in the frame's profile (SOUL_LEARN_ALL)
static bool frame_learn;
#if SOUL_EVENTS
// Depth floor (2.11) for the frame's profile, units (0 = off)
static uint8_t frame_floor;
#endif
#endif

/**
 * @brief Start of a frame: the bump guard counts the fast keys of one frame
 */
static void matrix_frame_begin(void) {
#if defined(SOUL_SETTINGS_OFFSET)
  const uint32_t now_us = soul_now_us();
  soul_bump_begin(&soul_bump, now_us);
  // Neighbour shadow from the last frame (2.08)
  soul_scan_begin(now_us);
  // Rapid Trigger +: the keys that have it (looked up four times a second)
  soul_rtp_frame(now_us);
  frame_lp_active = false;
#if SOUL_LIVE
  frame_lp_trim = soul_learn_trim(eeconfig->current_profile);
#endif
  frame_lp_frozen = soul_lp_frozen();
  frame_learn = soul_learn_all(eeconfig->current_profile);
#if SOUL_EVENTS
  frame_floor = (soul_settings->floor_on >> eeconfig->current_profile) & 1u
                    ? (soul_settings->floor_units ? soul_settings->floor_units
                                                  : SOUL_TRIAL_FLOOR)
                    : 0;
#endif
#endif
#if defined(MATRIX_QUIET_KEYS)
  quiet_store = now_us - quiet_store_us >= SOUL_SPEED_MIN_DT_US;
  if (quiet_store)
    quiet_store_us = now_us;
  // One key's turn for the whole work
  if (++quiet_turn >= matrix_keys())
    quiet_turn = 0;
  quiet_t *const q = &quiet[quiet_turn];
  q->adc = M_MAX(q->adc, QUIET_TURN);
#endif
}

#if defined(MATRIX_COMMON_MODE) && defined(MATRIX_QUIET_KEYS)
/**
 * @brief More than half of the keys are not at rest: is it all of them, by
 * the same amount?
 *
 * The common movement is measured by the keys that are at rest and within
 * MATRIX_COMMON_MODE of it. A larger shift that came at once (or one that
 * already looked like presses) left it nobody to ask: every key read about
 * 2 mm deep, for good (Attack Shark X68 HE, after a start). Three quarters of
 * the keys off by the same amount for MATRIX_LOST_MS is no hand. A flat thing
 * lying on the keyboard is not either: it presses them all the way down.
 */
MATRIX_COLD static void matrix_common_lost(void) {
  int16_t d[NUM_KEYS];
  uint32_t n = 0;
  const uint32_t keys = matrix_keys();
  for (uint32_t i = 0; i < keys; i++) {
    const int32_t rest = key_matrix[i].adc_rest_value;
    if (rest < 64)
      continue;
    const int16_t v = (int16_t)((int32_t)matrix_analog_read((uint8_t)i) -
                                cm16 / 16 - rest);
    uint32_t j = n++;
    for (; j && d[j - 1] > v; j--)
      d[j] = d[j - 1];
    d[j] = v;
  }
  if (n < 8)
    return;
  const int32_t by = d[n / 2], near = 24 + (by < 0 ? -by : by) / 4;
  uint32_t same = 0;
  for (uint32_t j = 0; j < n; j++)
    same += d[j] >= by - near && d[j] <= by + near;
  const uint32_t now = timer_read();
  if (same * 4 < n * 3 || by - lost_by > 8 || lost_by - by > 8 ||
      by * 4 > (int32_t)eeconfig->calibration.initial_bottom_out_threshold * 3 ||
      by < -MATRIX_COMMON_MOST) {
    lost_by = (int16_t)by;
    lost_ms = now;
  } else if (now - lost_ms >= MATRIX_LOST_MS) {
    matrix_rebase(by, true);
  }
}
#endif

#if defined(MATRIX_SHIFTS)
/**
 * @brief At the end of a scan: does every sensor move? If so, how far by now,
 * and is it over?
 */
MATRIX_COLD static void matrix_shift_frame(void) {
  int16_t d[NUM_KEYS], own[NUM_KEYS];
  uint32_t n = 0;
  if (!sh.on) {
    const int32_t off = cm16 - sh.from;
    const uint8_t ms = (uint8_t)timer_read();
    if (sh.ms != ms) {
      sh.ms = ms;
      sh.from += (off + 16) >> 5;
    }
    sh.wait -= sh.wait != 0;
    if (!sh.wait && (off > SHIFT_SLOW || off < -SHIFT_SLOW))
      sh.on = 1;
    return;
  }
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    const key_state_t *const km = &key_matrix[i];
    const int32_t rest = km->adc_rest_value;
    own[i] = 0;
    if (rest < 64)
      continue;
    const int32_t raw = matrix_analog_read((uint8_t)i);
    if (!sh.still)
      sh.last[i] = (int16_t)raw;
    const int32_t was = sh.last[i];
    const bool rests =
        !km->is_pressed && km->adc_filtered <= rest + noise_floor[i];
    // (Of two readings, against the noise)
    const int16_t v = (int16_t)(((raw + was - (cm16 >> 3)) >> 1) -
                                (rests ? rest : km->adc_filtered));
    // (Bit 0: a finger may be on it, bit 1: it is on its way up)
    own[i] = (int16_t)(v * 4 + (rests ? 0 : was - raw > SHIFT_UP ? 3 : 1));
    uint32_t j = n++;
    for (; j && d[j - 1] > v; j--)
      d[j] = d[j - 1];
    d[j] = v;
  }
  const int32_t by = d[n / 2], to = cm16 + by * 16;
  sh.still++;
  if (by - sh.by > 1 || by - sh.by < -1) {
    sh.still = 0;
    sh.by = by;
  }
  if (++sh.on < 3)
    return;
  int32_t all = (to - sh.from) >> 4;
  all = all < 0 ? -all : all;
  const int32_t near = 4 + (all >> 2) + (all >> 3);
  uint32_t same = 0;
  for (uint32_t j = 0; j < n; j++)
    same += d[j] >= by - near && d[j] <= by + near;
  // Not the others: a hand on the keys of one address, or on most of them (or
  // a flat thing, matrix_common_lost)
  const bool none =
      (sh.on == 3 && all < 5) || (sh.on > 3 && same * 4 < n * 3) ||
      by * 4 > (int32_t)eeconfig->calibration.initial_bottom_out_threshold * 3;
  if (!none && sh.still < SHIFT_STILL && sh.on < SHIFT_MOST)
    return;
  sh.on = sh.still = 0;
  sh.by = 0;
  if (none) {
    // (So little may be the start of one)
    sh.wait = all < 5 ? 2 : SHIFT_NOT;
    if (all >= 5)
      sh.from = cm16;
    return;
  }
  live16 = sh.from = cm16 = to;
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    const bool up = own[i] & 2;
    int32_t o = (own[i] >> 2) - by;
    uint32_t more = 0;
    if (o > near || o < (up ? 0 : -near)) {
      // A finger's, and how much of it is not known. For one on its way up a
      // rest that is too high is found as soon as the key is up, one that is
      // too low is a key that looks pressed
      o = 0;
      more = up ? (uint32_t)all / 4 : 0;
    } else if (o < 0 && (own[i] & 1) &&
               (all < SHIFT_LIGHTS || mf2_key[i].trend < 16)) {
      // It came up a little: its sensor or the finger. The rest stays: taken
      // down with a finger that let go, it was up to 11 counts too low, and a key
      // with a very shallow point pressed by itself until the rest was found.
      // (In a large one a key that was going down goes by its sensor: with 60
      // counts less it would be let go and press again)
      more = (uint32_t)-o;
    }
    if (o > SHIFT_SAME || o < -SHIFT_SAME || more)
      matrix_rebase_key(i, o, more, false);
  }
}
#endif

#if defined(MATRIX_COMMON_MODE) && defined(MATRIX_QUIET_KEYS)
/**
 * @brief How far the keys at rest have moved since the last scan, counts: the
 * middle one, or those that stay behind when that one is under a hand
 */
MATRIX_COLD static int32_t matrix_common_off(void) {
  // The median, the (cm_n / 2)th of the sorted values from 0 on: `under` of
  // them are less than at - MATRIX_COMMON_MODE. It is near 0, so a few steps
  // find it
  const uint32_t rank = cm_n / 2;
  uint32_t under = cm_under, at = MATRIX_COMMON_MODE;
  while (under > rank)
    under -= cm_count[--at];
  while (under + cm_count[at] <= rank)
    under += cm_count[at++];
  const int32_t off = (int32_t)at - MATRIX_COMMON_MODE;
  // A finger only presses down: when a fifth of the keys stay well under the
  // middle one it is hands on the others, and those that stay are what the
  // common movement is (45 keys under two hands took it 150 counts along, and
  // the untouched ones read as pressed for good once the hands had gone)
  int32_t by = 0;
  while (under * HANDS_PART > cm_n)
    under -= cm_count[at - (uint32_t)++by];
  const int32_t cm = cm16 < 0 ? -cm16 : cm16;
  return by * 4 > off + (cm >> 4) + HANDS_FROM * 4 ? off - by : off;
}
#endif

/**
 * @brief End of a frame: bump guard, Lowest point save, rest tracking and
 * the threshold save
 */
static void matrix_frame_end(void) {
#if defined(MATRIX_FILTER2) && defined(MATRIX_COMMON_MODE)
  const int32_t cm_was = cm16;
#endif
#if defined(SOUL_SETTINGS_OFFSET) && SOUL_STATS
  soul_stats_frame();
#endif
#if defined(MATRIX_COMMON_MODE)
  // To the median each frame (half way if it is near), with half of the keys
  // in use or more at rest (a hand on the board is not the supply)
  // (Keys past the board's own read 0 and rest at 0: never counted)
#if defined(MATRIX_QUIET_KEYS)
  if (!cm_used) {
    const uint32_t keys = matrix_keys();
    for (uint32_t i = 0; i < keys; i++)
      cm_used += key_matrix[i].adc_rest_value >= 64;
  }
  const uint32_t used = cm_used;
  if (cm_n >= 8 && cm_n * 2u >= used) {
    const int32_t off = matrix_common_off();
#else
  uint32_t used = 0;
  const uint32_t keys = matrix_keys();
  for (uint32_t i = 0; i < keys; i++)
    used += key_matrix[i].adc_rest_value >= 64;
  if (cm_n >= 8 && cm_n * 2 >= used) {
    // Insertion sort
    for (uint32_t a = 1; a < cm_n; a++) {
      const int16_t v = cm_dev[a];
      uint32_t b = a;
      for (; b && cm_dev[b - 1] > v; b--)
        cm_dev[b] = cm_dev[b - 1];
      cm_dev[b] = v;
    }
    const int32_t off = cm_dev[cm_n / 2];
#endif
    // (All the way when it is more than noise, round 9: lights that change
    // took 5 scans to be taken off, and all that time looked like a finger)
    cm16 += off * (off > 2 || off < -2 ? 16 : 8);
    if (cm16 > MATRIX_COMMON_MOST * 16)
      cm16 = MATRIX_COMMON_MOST * 16;
    if (cm16 < -MATRIX_COMMON_MOST * 16)
      cm16 = -MATRIX_COMMON_MOST * 16;
#if defined(MATRIX_QUIET_KEYS)
    lost_ms = timer_read();
    lost_by = 0;
  } else if (cm_n * 2u < used) {
    matrix_common_lost();
#endif
  }
#if defined(MATRIX_SHIFTS)
  // (Hands flat on the keys: what most of them do is no shift)
  if (cm_n * 3u < used * 2u && !sh.on)
    sh.wait |= 2;
#endif
  cm_n = 0;
#if defined(MATRIX_QUIET_KEYS)
  cm_under = 0;
  memset(cm_count, 0, sizeof(cm_count));
#endif
#if defined(MATRIX_FILTER2)
  mf2_shift = (cm16 > cm_was ? cm16 - cm_was : cm_was - cm16) >> 1;
#endif
#endif
#if defined(MATRIX_LIVE) && defined(MATRIX_COMMON_MODE)
  live16 += (cm16 - live16) / 2;
#endif
#if defined(MATRIX_SHIFTS)
  matrix_shift_frame();
#endif
#if defined(SOUL_SETTINGS_OFFSET)
  const uint32_t now_us = soul_now_us();
  soul_bump_end(&soul_bump, now_us);
  soul_lp_task(now_us, frame_lp_active);
#endif
  matrix_track(timer_read());
}

#if defined(MATRIX_QUIET_KEYS)
// The strictest widening of a quiet range: a travel of `c` within
// SOUL_SPEED_SPAN_US (never under 1.4 ms) stays under `speed` units/ms
#define QUIET_SPAN(speed) ((int32_t)(speed) * 11 / 8)

/**
 * @brief Whether a key can be quiet from the next scan on, and its range
 *
 * Called after the whole work on it, when it is not pressed and slower than 3
 * units/ms. The range [lo, hi] of travel (before the
 * dead zones) and the least filtered reading are cut at everything that could
 * change the key's state (r7, see "Quiet keys" above).
 *
 * @param i Key index
 * @param d Travel now, before the dead zones
 * @param k The settings the key plays with
 * @param firm Its firm point
 * @param intent, plain, lp, rt_off As in matrix_scan_key
 */
MATRIX_COLD static void
matrix_quiet_set(uint32_t i, int32_t d, uint32_t now_us, const soul_key_t *k,
                 const actuation_t *a, int32_t firm, bool intent, bool plain,
                 bool lp, bool learns, bool rt_off) {
  quiet_t *q = &quiet[i];
  const key_state_t *km = &key_matrix[i];
  const intent_state_t *st = &intent_state[i];
  const int32_t was = q->lo;
  q->adc = QUIET_AWAKE;
  // Half way down (190 units and more: the bottom is learned there), or the
  // speed window is not full yet
  if (d >= 190 || st->speed.count < SOUL_SPEED_WINDOW ||
      bitmap_get(deep_press, i))
    return;

  // No speed over the key's own limit inside the range, nor from a sample
  // still in the window to its deep end
  const int32_t most = QUIET_SPAN(k->it_speed ? k->it_speed : 1);
  int32_t least = d;
  for (uint32_t j = 0; j < SOUL_SPEED_WINDOW; j++)
    least = M_MIN(least, (int32_t)st->speed.d[j]);
  int32_t lo, hi;
  if (d < SOUL_ECHO_STRIKE_D) {
    // Too shallow to be a strike or to shadow a key that could fire
    hi = M_MIN(least + most, SOUL_ECHO_STRIKE_D - 1);
    lo = hi - most;
  } else {
    // Under 3 units/ms: no strike, no shadow. The range moves only as far as
    // it must, so noise as wide as the range settles into it
    const int32_t w = M_MIN(most, QUIET_SPAN(3));
    lo = was < d - w + 1 ? d - w + 1 : was > d - 1 ? d - 1 : was;
    lo = M_MAX(lo, SOUL_ECHO_STRIKE_D);
    hi = M_MIN(lo + w, least + most);
  }
  if ((intent ? &st->rebound : REBOUND(i))->armed)
    return;
  // (`a`: the key's actuation and Rapid Trigger distances in use, which a key
  // that learns has made its own, 4.0)
  uint32_t adc = 0;
  int32_t point = plain ? M_MAX(firm, SOUL_PLAIN_POINT) : firm;
  if (!intent)
    // (no speed of its own: from the travel of the last two scans)
    soul_shadow.v[i] = 0;
  if ((intent ? st->phase : km->key_dir) == 0) {
    // INTENT_IDLE / KEY_DIR_INACTIVE: not as far down as a slow press fires
    if (point || !intent)
      hi = M_MIN(hi, point - 1);
  } else {
    // Let go and not back at the top: not under where it turned or resets,
    // not as far down as a re-press, and over its noise
    int32_t turn = km->extremum, down = rt_off ? 0 : a->rt_down;
    adc = rt_ext_adc[i];
    const bool on = lp || a->continuous;
    if (intent) {
      const int32_t early = soul_intent_point(k);
      turn = st->extremum;
      adc = st->ext_adc;
      if (!point || (down && !on ? st->by_intent : early < point))
        point = early;
      down = down ? down + 1 : k->it_lift ? k->it_lift : 1;
    } else if (on) {
      point = 1;
    }
    lo = M_MAX(lo, M_MAX(turn, point));
    hi = M_MIN(hi, turn + down - 1);
    adc = M_MAX(adc, (uint32_t)km->adc_rest_value + noise_floor[i] + 1u);
  }

  // The event log's strokes, and a trace being recorded
#if SOUL_EVENTS
  const uint32_t busy = soul_ev_busy[i];
#endif
  if (learns) {
    // Lowest point mode (4.0: any key that learns): its stroke starts, ends,
    // goes deeper, sits still
    const lp_key_t *p = &soul_lp_keys[i];
    const int32_t gate = (int32_t)soul_lp_learned[i].rest + 2;
    if (!p->in_stroke) {
      hi = M_MIN(hi, gate - 1);
    } else {
      // (awake for the last bit of "sat still for 1 s", so it ends on time and
      // learns the same rest movement: a turn comes round in under 50 ms)
      if ((p->deep && !p->deep_held) ||
          now_us - p->still_us >= LP_STILL_US - 50000u)
        return;
      lo = M_MAX(lo, M_MAX(gate, (int32_t)p->still_ref - LP_STILL_BAND));
      hi = M_MIN(hi, M_MIN((int32_t)p->still_ref + LP_STILL_BAND,
                           (int32_t)p->peak));
      if (p->deep)
        lo = M_MAX(lo, LP_MISS_DEPTH);
      else
        hi = M_MIN(hi, LP_MISS_DEPTH - 1);
    }
  }
#if SOUL_EVENTS
  else if (busy) {
    lo = M_MAX(lo, SOUL_EV_END);
  } else {
    hi = M_MIN(hi, SOUL_EV_GATE - 1);
  }
  if (busy & SOUL_EV_BUSY_TRACE)
    return;
#else
  // (no event log in this build: as narrow all the same, see above)
  else {
    hi = M_MIN(hi, QUIET_NO_EVENTS_TOP);
  }
#endif
  if (soul_kp.running && (k->flags & SOUL_KEY_PRINT) && i < SOUL_KP_KEYS) {
    // Key Print: no stroke, and no more wobble than it knows
    const kp_key_t *p = &soul_kp.keys[i];
    if (p->in_stroke)
      return;
    lo = M_MAX(lo, (int32_t)p->rest_level);
    hi = M_MIN(hi, (int32_t)p->rest_level + p->rest_wobble);
  }
  lo = M_MAX(lo, 0);
  if (d < lo || d > hi)
    return;
  q->lo = (uint8_t)lo;
  q->span = (uint8_t)(hi - lo);
  q->adc = (uint16_t)adc;
}
#endif

#if defined(MATRIX_LIVE)
#define MATRIX_LIVE_PASS matrix_live_pass
MATRIX_COLD static uint32_t matrix_live_index(uint32_t key) {
  uint32_t j = 0;
  while (j < live_n && live_key[j] != key)
    j++;
  return j;
}

#if !defined(MATRIX_COMMON_MODE)
/**
 * @brief Live read without the common-shift removal: another key that is up
 * wants on the list at now_us. True: too many at once
 *
 * More than LIVE_FLOOD_KEYS in one scan are no fingers but the sensors'
 * supply (lights, USB): read more often, such a step would look like a fast
 * finger. Keys that are up are then read with their columns only for a while,
 * as without live reading.
 */
#define LIVE_FLOOD_KEYS 3
#define LIVE_FLOOD_SCAN_US 450
#define LIVE_FLOOD_US 5000
MATRIX_COLD static bool matrix_live_flood(uint32_t now_us) {
  static uint32_t since_us, flood_us;
  static uint8_t n;
  static bool flood;
  if (flood) {
    if (now_us - flood_us < LIVE_FLOOD_US)
      return true;
    flood = false;
    n = 0;
  }
  if (!n || now_us - since_us > LIVE_FLOOD_SCAN_US) {
    since_us = now_us;
    n = 0;
  }
  if (++n <= LIVE_FLOOD_KEYS)
    return false;
  flood = true;
  flood_us = now_us;
  // The ones before it too
  for (uint32_t j = live_n; j-- > 0;)
    if (!key_matrix[live_key[j]].is_pressed) {
      live_n--;
      live[j] = live[live_n];
      live_key[j] = live_key[live_n];
      live_changed = true;
    }
  return true;
}
#endif

// Where the filter has a key, 1/256 counts over its rest
static int32_t matrix_over_rest(uint32_t i) {
  return ((key_matrix[i].adc_filtered - key_matrix[i].adc_rest_value) * 16 +
          EMA_FRAC(i)) *
         16;
}

#if defined(MATRIX_TRUST)
/**
 * @brief Count a key's stroke: once it is far enough down, or once it is back
 * at the top without. (A slow one can be off the list in between)
 */
MATRIX_COLD static void matrix_trust(uint32_t i) {
  const key_state_t *const km = &key_matrix[i];
  intent_state_t *const st = &intent_state[i];
  if (km->distance >= TRUST_REAL) {
    if (!(st->trust_now & TRUST_WENT) && st->trust < TRUST_MOST)
      st->trust++;
    st->trust_now = TRUST_WENT;
  } else if (km->adc_filtered <= km->adc_rest_value + 1u) {
    if (st->trust_now == TRUST_TOUCHED)
      st->trust = (uint8_t)M_MAX(st->trust - TRUST_TOUCH, 0);
    st->trust_now = 0;
  }
}
#else
#define matrix_trust(i) ((void)0)
#endif

/**
 * @brief Live read: after a key's turn in the scan, on or off the list
 *
 * With the list full a moving key takes the place of one that is only held.
 */
MATRIX_COLD static void matrix_live_note(uint32_t key, bool want, bool moving,
                                         uint32_t now_us, int32_t err) {
  uint32_t j = matrix_live_index(key);
  matrix_trust(key);
  if (!want) {
    if (j < live_n) {
      live_n--;
      live[j] = live[live_n];
      live_key[j] = live_key[live_n];
      live_changed = true;
    }
    return;
  }
  if (j == live_n) {
#if !defined(MATRIX_COMMON_MODE)
    if (!key_matrix[key].is_pressed && matrix_live_flood(now_us))
      return; // (j may be past the end now)
#endif
    if (j == LIVE_MAX) {
      if (!moving)
        return;
      for (j = 0; j < LIVE_MAX && live[j].moving; j++)
        ;
      if (j == LIVE_MAX)
        return;
    } else {
#if defined(MATRIX_COMMON_MODE)
      if (!live_n)
        live16 = cm16, live_shift = 0;
#endif
      live_n++;
    }
    // (Its level is half as high from now on, and so is what the noise of
    // single readings has put in the trend: that alone was past it. Not if
    // "always reading" is off: then nothing changes for it)
    if (!soul_settings->live_off)
      mf2_key[key].trend >>= 1;
    live_key[j] = (uint8_t)key;
    live[j].fresh = 0;
    live[j].track.on = false;
    live[j].track.ahead = 0;
    live[j].track.at = (int16_t)(matrix_over_rest(key) >> 5);
#if defined(MATRIX_LIVE_TURN_US)
    live[j].track_us = now_us;
#endif
    live[j].moving = !moving;
    live[j].busy = 0;
#if defined(SA_USB_LOCK)
    live[j].fast = false;
#endif
  }
  if (live[j].moving != moving) {
    live[j].moving = moving;
    live_changed = true;
  }
  if (moving)
    live[j].busy = LIVE_BUSY_MS;
  live[j].us = now_us;
  live[j].err = (int16_t)err;
}

#if defined(SA_USB_LOCK)
/**
 * @brief Whether a live key is worth a reading in step with the PC: from about
 * 110 mm/s on until under about 80
 *
 * It costs readings (two a poll instead of 2.3) and the filter goes by them: a
 * slow press would be decided on later than the step saves (sa_delay_test.c).
 * So would the next slow press after a key that is only held.
 */
static void matrix_live_fast(uint32_t key, int32_t speed) {
  const uint32_t j = matrix_live_index(key);
  if (j == live_n)
    return;
  speed = speed < 0 ? -speed : speed;
  const bool fast = live[j].moving && speed >= (live[j].fast ? 80 : 112);
  if (live[j].fast != fast) {
    live[j].fast = fast;
    live_changed = true;
  }
}
#endif

// What the last live reading brought, for matrix_live_sure (dt 0: taken)
static struct {
  uint32_t us;  // when
  uint16_t dt;  // since the one before, us
  int16_t dx;   // how far it went, 1/8 counts
  int16_t most; // mt_ahead
  uint8_t key;
} live_step;
/**
 * @brief Live read: a live key's new reading for the early press
 *
 * @param v Its slot, still with the time of the reading before. (Not where
 * some of those are its column's own, MATRIX_LIVE_TURN_US: `track` does not see
 * them, and with the time from there on every key looked 8 % too fast)
 * @param at The reading, 1/16 counts
 */
MATRIX_COLD static void matrix_live_follow(uint32_t i, live_t *v, int32_t at,
                                           uint32_t now_us) {
#if defined(MATRIX_LIVE_TURN_US)
  const uint32_t dt = now_us - v->track_us;
  v->track_us = now_us;
#else
  const uint32_t dt = now_us - v->us;
#endif
  const key_state_t *const km = &key_matrix[i];
  at -= km->adc_rest_value * 16;
  // How far it went, for matrix_live_sure
  live_step.us = now_us;
  live_step.key = (uint8_t)i;
  live_step.dt = (uint16_t)M_MIN(dt, 8000u);
  live_step.dx = (int16_t)((at >> 1) - v->track.at);
  live_step.most = MT_GAIN;
  v->track.at = (int16_t)(at >> 1);
  if (km->is_pressed)
    v->track.ahead = 0;
  if (km->is_pressed || dt > MT_GAP_US)
    v->track.on = false;
  else if (v->track.on) {
#if defined(MT_BY_PLACE)
    const int32_t was = v->track.x;
#endif
    mt_step(&v->track, at * 16, dt);
#if defined(MT_BY_PLACE)
    live_step.dx = (int16_t)((v->track.x - was) >> 5);
    live_step.most = INT16_MAX;
#endif
  } else
    mt_start(&v->track, matrix_over_rest(i) / 16, mf2_key[i].trend);
}

#if defined(SA_LIVE_EVEN)
// How many live keys are not down (matrix_track.h MT_HOLD)
MATRIX_COLD static uint32_t live_up(void) {
  uint32_t n = 0;
  for (uint32_t j = 0; j < live_n; j++)
    n += !key_matrix[live_key[j]].is_pressed;
  return n;
}
#else
#define live_up() live_n
#endif

// What matrix_live_sure made of the key's speed (matrix_track.h MT_DEEP): not
// read live, under its limit, or ahead of it
static enum { LIVE_PACE_NONE, LIVE_PACE_SLOW, LIVE_PACE_NEAR } live_pace;

/**
 * @brief Live read: is this key past its early point (and out of its noise),
 * and over its speed limit for long enough?
 *
 * If so the filter goes on from where the key is.
 *
 * @param us How long a fast press must stay fast by the filter's rule
 * @param lp Lowest point mode
 *
 * @return `us`, or UINT32_MAX: this key goes by intent_state[i].sure instead
 * (MT_OVER, never either: it is past its point and over its limit, or close)
 */
MATRIX_COLD static uint32_t matrix_live_sure(uint32_t i, const soul_key_t *k,
                                             uint32_t us, uint32_t now_us,
                                             bool lp) {
  (void)lp;
  live_pace = LIVE_PACE_NONE;
  key_state_t *const km = &key_matrix[i];
  const mf2_key_t *const f = &mf2_key[i];
  const uint32_t j = matrix_live_index(i);
  intent_state[i].sure = false;
  const bool idle = j != live_n && soul_intent_on(k) &&
                    intent_state[i].phase == INTENT_IDLE;
  track_t *const t = &live[j].track; // (only read if there is one)
  distance_curve_t c = curve;
#if defined(DISTANCE_LUT_HEADER)
  // (The board's own table, distance_lut_keychron.h: k = 3 and 8 % more is as
  // steep, within 3 % down to 1.2 mm)
  if (!c.k)
    c = (distance_curve_t){49200, 35250};
#endif
  // The speed in travel units: how steep the curve is where the key is
  // (255 k / log(1 + k) / (span + k x); 91 / 512 for 256 us and the units)
  const int32_t x = idle ? (t->x - 64) >> 8 : 0;
  const int32_t steep = (int32_t)((c.scale >> 4) * (c.k >> 8) >> 9);
  const int32_t unit =
      91 * (km->adc_bottom_out_value - km->adc_rest_value +
            (int32_t)(c.k * (uint32_t)(x > 0 ? x : 0) >> 14));
  const int32_t limit = k->it_speed * unit; // (3 at least: soul_key_fix)
  // (Not while no key is read live: matrix_track.h MT_ALONE)
  if (idle && now_us - live_step.us < 4000) {
    if (live_step.dt && live_step.key == i)
      mt_ahead(t, live_step.dx, live_step.dt, limit / steep * MT_PACE >> 4,
               live_step.most);
    live_step.dt = 0;
    live_pace = t->ahead >= MT_AHEAD * 16 ? LIVE_PACE_NEAR : LIVE_PACE_SLOW;
  }
  if (!idle || !t->on) {
#if defined(MATRIX_LIVE_TURN_US)
    // (3 counts over its floor: noise that doubled at once was as fast, and the
    // floor still that of before)
    if (km->adc_filtered <= km->adc_rest_value + noise_floor[i] + MT_SPARE)
      return UINT32_MAX;
#endif
#if defined(MT_ALONE)
    // (No key is read live: matrix_track.h)
    if (!lp && now_us - live_last_us > MT_ALONE_US)
      return f->trend < MT_ALONE(f->calm) ? UINT32_MAX : us;
#endif
    return f->trend < MT_MOVING ? UINT32_MAX : us * MT_OTHERS;
  }
  const int32_t speed = t->w * steep;
#if defined(MATRIX_TRUST)
  if (speed >= limit - limit / 4 && x > 0 &&
      matrix_distance(i, (uint16_t)(km->adc_rest_value + x)) >=
          soul_intent_point(k))
    intent_state[i].trust_now |= TRUST_TOUCHED;
  if (intent_state[i].trust >= TRUST_HALF)
    us /= 2;
#if defined(TRUST_QUARTER)
  if (intent_state[i].trust >= TRUST_QUARTER)
    us /= 2;
#endif
#endif
  // The floor is the noise and as much again for a finger that brushes the
  // key. One that is really fast is hardly that: half (all of the noise). From
  // 8 units/ms on (125 mm/s) with the default limit of 6, later with a lower
  // limit. Not on a noisy sensor, whose speed is noise too
  int32_t floor_ = noise_floor[i];
  const int32_t calm = f->calm;
  if (calm <= MT_QUIET && speed >> 1 >= unit * 10 - limit)
    floor_ >>= 1;
  const uint32_t adc = km->adc_rest_value + (uint32_t)x;
  // (Only a key that has really come down since it set off, and that the filter
  // sees go down: a noisy sensor that has warmed up or a finger that shakes at
  // the point does neither. And after one wild reading of a key that is let go
  // slowly, the way back from it looked like a finger that comes down)
  if (x > floor_ + MT_SPARE && speed >= limit &&
      t->x - t->low > floor_ * 128 && f->trend * 4 > calm &&
      matrix_distance(i, (uint16_t)adc) >= soul_intent_point(k)) {
    // (At the limit itself, by the key's noise and how many keys share the
    // readings: an eighth as long as by the filter for one quiet key)
    if (mt_sure(t, (uint32_t)speed, (uint32_t)limit,
                us * (uint32_t)calm * MT_HOLD(live_up()) >> 8, now_us)) {
      intent_state[i].sure = true;
      if (adc > km->adc_filtered)
        km->adc_filtered = (uint16_t)adc;
    }
    return MT_OVER;
  }
  t->over = false;
#if !defined(MATRIX_RT_GUARD_SLOW)
  // (Read this often, its speed is known well enough for the firm point from
  // three quarters of the limit on)
  if (speed >= limit - limit / 4)
    return MT_OVER;
#endif
  return UINT32_MAX;
}

/**
 * @brief How far the resting keys of an address have moved together since the
 * common movement `base` (x16) was measured: their median off the address's
 * usual one, 0 up to LIVE_SHIFT_MIN
 *
 * One scan is too late for that: lights that change looked like fingers on
 * keys with a very shallow point (sa_live_test.c).
 */
#if defined(MATRIX_NO_COL_STEP) || !defined(MATRIX_COMMON_MODE)
// (A board with no lights, whose sensors have a quiet supply of their own:
// once a scan, cm16, is soon enough)
#define matrix_col_step(keys, n, base) ((void)(keys), (void)(n), (void)(base), 0)
#else
MATRIX_COLD static int32_t matrix_col_step(const uint8_t *keys, uint32_t n,
                                           int32_t base) {
  int32_t dev[16];
  uint32_t m = 0;
  // (More: a whole frame at once)
  if (n > 16)
    return 0;
  for (uint32_t k = 0; k < n; k++) {
    const uint32_t i = keys[k];
    const key_state_t *const km = &key_matrix[i];
    if (km->is_pressed || km->adc_rest_value < 64 ||
        km->adc_filtered > km->adc_rest_value + noise_floor[i])
      continue;
    const int32_t v =
        ((int32_t)matrix_analog_read((uint8_t)i) - km->adc_rest_value) * 16 -
        base;
    uint32_t j = m++;
    for (; j && dev[j - 1] > v; j--)
      dev[j] = dev[j - 1];
    dev[j] = v;
  }
  // (Few keys at rest: they may be fingers)
  if (m < 3 || m * 2 < n)
    return 0;
  int16_t *const usual = &col_usual[col_now];
  // After the rests moved (matrix_rebase), or back with the other addresses
  // after something else (a hand flat on a whole row): no step from here
  if (*usual == COL_USUAL_NEW || (dev[m / 2] <= COL_USUAL_NEAR &&
                                  dev[m / 2] >= -COL_USUAL_NEAR))
    *usual = (int16_t)M_MAX(-32000, M_MIN(dev[m / 2], 32000));
  const int32_t mid = dev[m / 2] - *usual;
  if (mid <= LIVE_SHIFT_MIN && mid >= -LIVE_SHIFT_MIN) {
    *usual = (int16_t)(*usual + mid / 8);
    return 0;
  }
#if defined(MATRIX_SHIFTS)
  // All of them, that far: every sensor, or a hand on this address (the next
  // scans tell)
  const int32_t least = (dev[mid > 0 ? m / 4 : m - 1 - m / 4] - *usual) * 2;
  if (!sh.wait && (mid > 0 ? mid > SHIFT_FROM && least > mid
                           : mid < -SHIFT_FROM && least < mid))
    sh.on = 1;
#endif
  // (One that stays is no step: about 10 ms a count)
  *usual = (int16_t)(*usual + (mid > 0 ? 1 : -1));
  return mid;
}
#endif

#if !defined(MATRIX_COMMON_MODE)
#define matrix_live_shift(keys, n) ((void)(keys), (void)(n))
#else
// Live read: the common movement for live readings, from the address just read
static void matrix_live_shift(const uint8_t *keys, uint32_t n) {
  const int32_t was = live16;
  live16 = M_MAX(-MATRIX_COMMON_MOST * 16,
                 M_MIN(was + matrix_col_step(keys, n, was) / 2,
                       MATRIX_COMMON_MOST * 16));
  live_shift = (live16 > was ? live16 - was : was - live16) / 2;
}
#endif
#else
#define MATRIX_LIVE_PASS false
#endif

#if defined(SOUL_SETTINGS_OFFSET)
/**
 * @brief A key that learns changed what it learned in this scan: it is saved
 * later and its light shows it, or, in a locked profile, it is put back
 *
 * @param i The key
 * @param before Its learned values before the scan
 * @param more What else it had learned before the scan
 */
static void matrix_lp_changed(uint32_t i, const lp_learned_t *before,
                              const lp_more_t *more) {
  lp_learned_t *const l = &soul_lp_learned[i];
  lp_key_t *const k = &soul_lp_keys[i];
  if (frame_lp_frozen) {
    // Locked: the counts go on, nothing changes (4.0: nor what it has seen,
    // which the values in use follow)
    *l = *before;
    k->more = *more;
    return;
  }
  soul_lp_dirty = true;
  // Its light flashes red when it gets stricter, green when looser (4.0:
  // the let-go distance too)
  if (l->speed > before->speed || l->firm > before->firm ||
      k->more.rt > more->rt)
    soul_live_changed((uint8_t)i, 1);
  else if (l->speed < before->speed || l->firm < before->firm ||
           k->more.rt < more->rt)
    soul_live_changed((uint8_t)i, -1);
}
#endif

/**
 * @brief Work on one key's new reading
 *
 * @param i Key index
 * @param now_us When the reading was taken (Soul builds)
 * @param lowest Lowest point mode on (Soul builds)
 * @param err Quiet keys (r7): the reading minus the filtered value; the
 * caller (matrix_scan_keys) has run the filter
 */
#if defined(MATRIX_QUIET_KEYS)
// (its own function, so the loop over the quiet keys has the registers)
__attribute__((noinline))
#endif
static void matrix_scan_key(uint32_t i, uint32_t now_us, bool lowest
#if defined(MATRIX_QUIET_KEYS)
                            ,
                            int32_t err
#endif
) {
  (void)now_us;
  (void)lowest;
  // Layer and menu keys: a plain press, never early (Soul builds)
  bool plain = false;
#if defined(MATRIX_QUIET_KEYS)
  if (quiet[i].adc != QUIET_AWAKE) {
    // It was quiet: the speeds as they were at the last scan (the speed
    // window itself was kept up; Key Print's own is the same one)
    soul_speed_t *sp = &intent_state[i].speed;
    soul_shadow.v[i] = (int16_t)soul_speed_again(sp);
    if (soul_kp.running && i < SOUL_KP_KEYS)
      soul_kp.keys[i].speed = *sp;
  }
#elif defined(MATRIX_COMMON_MODE)
  // Off the common movement; keys at rest measure it for the next frame
  const int32_t rest_now = key_matrix[i].adc_rest_value;
#if defined(MATRIX_FILTER2)
  // (to 1/16 count; rounded to a whole one before)
  int32_t raw16 = (int32_t)matrix_analog_read(i) * 16 - cm16;
  raw16 = raw16 < 0 ? 0 : raw16 > ADC_MAX_VALUE * 16 ? ADC_MAX_VALUE * 16 : raw16;
  const int32_t raw_cm = (raw16 + 8) >> 4;
#else
  int32_t raw_cm = (int32_t)matrix_analog_read(i) - ((cm16 + 8) >> 4);
  raw_cm = raw_cm < 0 ? 0 : raw_cm > ADC_MAX_VALUE ? ADC_MAX_VALUE : raw_cm;
#endif
#if defined(MATRIX_MEAN_REST)
  // Measured from the idle mean, by the keys that have one (2.10): the
  // low-edge rest sits under the noise, so the shift taken off moved every
  // reading down into it, rest tracking followed, and the next shift went
  // further (the MAD68 checks: every rest 96 counts down in 2 minutes)
  // A key with no mean yet (the first second or so, a key held at plug-in)
  // measures from its low-edge rest as before: with none counted, lights
  // that came on (or changed) before the means were ready moved every key
  // uncorrected (the X68 HE checks, sa_holds_test.c: phantom holds)
  const int32_t x16 = raw_cm * 16 - (int32_t)mean16[i];
  const int32_t dev = gate16[i] ? (x16 >= 0 ? x16 + 8 : x16 - 8) / 16
                                : raw_cm - rest_now;
#else
  const int32_t dev = raw_cm - rest_now;
#endif
  if (!key_matrix[i].is_pressed && rest_now >= 64 &&
      dev < MATRIX_COMMON_MODE && dev > -MATRIX_COMMON_MODE)
    cm_dev[cm_n++] = (int16_t)dev;
#if defined(MATRIX_FILTER2)
  const int32_t err = matrix_filter2(i, (uint32_t)raw16, false);
#else
  const int32_t err = matrix_filter(i, matrix_spike_gate(i, (uint16_t)raw_cm));
#endif
#elif defined(MATRIX_FILTER2)
  const int32_t err =
      matrix_filter2(i, (uint32_t)matrix_analog_read(i) << 4, false);
#else
  const int32_t err =
      matrix_filter(i, matrix_spike_gate(i, matrix_analog_read(i)));
#endif
  const actuation_t *actuation = &CURRENT_PROFILE.actuation_map[i];

  // (These count scans)
#if defined(MATRIX_BOTTOM_CAPTURE_MS)
  // (during the check nothing is learned the other way)
  if (capture) {
    if (!MATRIX_LIVE_PASS)
      matrix_capture_bottom(i, err);
  } else
#endif
      if (!MATRIX_LIVE_PASS)
    matrix_learn_bottom_out(i, err);

#if defined(MATRIX_NOISE_FLOOR)
  const bool in_noise = key_matrix[i].distance == 0;
#endif
#if !defined(SOUL_SETTINGS_OFFSET)
  key_matrix[i].distance = matrix_distance(i, key_matrix[i].adc_filtered);
#else
  const soul_key_t *soul = SOUL_KEY(i);
  const bool was_pressed = key_matrix[i].is_pressed;
  // The firm point: the key's actuation point, or in Lowest point mode the
  // learned one (never later than the actuation point)
  uint8_t firm = actuation->actuation_point;
  soul_key_t lp_key;
  // Dynamic Keystroke turns Rapid Trigger off while the key is down; that
  // must leave Lowest point and Intent Trigger alone (only the Rapid Trigger
  // part goes), or the key flips between the two and chatters
  const bool rt_off = bitmap_get(rapid_trigger_disabled, i);
  // Layer, profile and menu keys never fire early (2.10): a resting finger
  // must not open the Fn layer
  plain = soul_plain_key(i);
#if defined(SOUL_NO_LOWEST)
  const bool lp = false, learns = false;
#else
  // 4.0: where every setting adjusts itself, a key with early presses plays
  // and learns as in Lowest point mode, and any other key learns its
  // actuation point and its Rapid Trigger distances
  const bool learn_all = frame_learn && !plain;
  const bool lp = !plain && soul_rest_trusted() &&
                  (lowest || (learn_all && soul_intent_on(soul)));
  const bool learns = lp || learn_all;
#endif
  // The key's own actuation point (a plain key that learns starts from it)
  const uint8_t own_point = actuation->actuation_point;
  (void)own_point;
  (void)learns;
  // What the key learned, with the profile's stricter / looser trim (2.10)
  lp_learned_t lp_l = soul_lp_learned[i];
  // The actuation and Rapid Trigger distances it plays with
  actuation_t act;
  if (learns) {
    const lp_key_t *const lk = &soul_lp_keys[i];
    act = *actuation;
    act.rt_down = lp_rt(lk, act.rt_down);
    act.rt_up = lp_rt(lk, act.rt_up);
    if (lp) {
#if SOUL_LIVE
      lp_l.speed = lp_trim_step(lp_l.speed, frame_lp_trim);
#endif
      lp_effective_key(soul, &lp_l, lk, &lp_key, &firm);
#if SOUL_EVENTS
      // Depth floor (2.11): no early fire shallower than the floor, in the
      // profiles where it is on (the Proof Recorder showed it pays)
      if (frame_floor)
        lp_key.it_point = soul_floor_point(lp_key.it_point, firm, frame_floor);
#endif
    } else {
      firm = act.actuation_point = lp_plain(soul, &lp_l, lk, own_point, &lp_key);
    }
    soul = &lp_key;
    actuation = &act;
  }
  // How long a fast press must stay fast: Lowest point mode's strict steps
  // confirm it for longer
  uint32_t confirm_us = lp ? lp_confirm_us(&lp_l) : INTENT_CONFIRM_US;
#if defined(MT_DEEP)
  // (... all of it, also where the others wait no longer)
  const uint32_t strict_us = confirm_us > INTENT_CONFIRM_US ? confirm_us : 0;
#endif
#if defined(MATRIX_LIVE)
  // A key that is always read: from where it is, not from the filter
  confirm_us = matrix_live_sure(i, soul, confirm_us, now_us, lp);
#elif defined(MATRIX_FILTER2)
  if (mf2_key[i].trend < MT_MOVING)
    confirm_us = UINT32_MAX;
#endif
  const uint8_t raw_distance = matrix_distance(i, key_matrix[i].adc_filtered);
#if defined(MT_DEEP)
  // Deeper than a brush goes, and still over the limit: it waits no longer
  // (Lowest point mode too: without this it was up to half a millisecond later
  // than in 3.1.1 at 150 to 200 mm/s with always reading off, and up to a
  // millisecond with two keys at once. A key that has learnt to be strict
  // still waits for the longer time its step asks for)
  if (raw_distance >= MT_DEEP) {
#if defined(MATRIX_LIVE)
    // (.. by how far it is ahead, where it is read live)
    // (Only one that is out of its noise. One that was not, with a very shallow
    // point, fell back into it at the next reading and pressed twice: 1 of 90
    // strokes, sa_shift_test.c hands)
    if (live_pace == LIVE_PACE_NEAR && !strict_us)
#if defined(MATRIX_NOISE_FLOOR)
      intent_state[i].sure = !matrix_in_noise(i, in_noise);
#else
      intent_state[i].sure = true;
#endif
    else if (live_pace != LIVE_PACE_SLOW)
      confirm_us = strict_us;
#if defined(MT_BY_PLACE)
    // (.. or by 3.1.1's own rule: with two keys on their way on the MAD68 HE one
    // press in 20 was 5 ms later than that)
    else if (confirm_us > INTENT_CONFIRM_US)
      confirm_us = strict_us ? strict_us : INTENT_CONFIRM_US;
#endif
#else
    confirm_us = strict_us;
#endif
  }
#endif
  // Key Print reads the travel before the dead zones (it learns the rest
  // wobble from it)
  if (soul_kp.running && (soul->flags & SOUL_KEY_PRINT))
    kp_feed(&soul_kp, (uint8_t)i, raw_distance, now_us);
  key_matrix[i].distance = soul_dead_zone(soul, raw_distance);
#if defined(MATRIX_NOISE_FLOOR)
  if (matrix_in_noise(i, in_noise))
    key_matrix[i].distance = 0;
#endif

  // Shallow fire stays off until rest is trusted (soul_rest.c)
  const bool intent = soul_intent_on(soul) && !plain && soul_rest_trusted();
  if (!intent) {
    if (intent_state[i].phase != INTENT_IDLE || intent_state[i].run ||
        intent_state[i].pressed) {
      // Intent Trigger was turned off: start clean next time (no fast run
      // carried over). The speed stays: it is kept up to date for every key
      // (the hold guard of Rapid Trigger below uses it)
      const soul_speed_t speed = intent_state[i].speed;
      intent_state[i] = (intent_state_t){0};
      intent_state[i].speed = speed;
    }
    soul_speed_feed(&intent_state[i].speed, raw_distance, now_us);
  }
  if (intent) {
    // Intent Trigger / Ultra Click decide the press for this key. The key's
    // actuation point is the firm point. If the key also has Rapid Trigger
    // on, its distances decide let-go and re-press once the key is down,
    // with its Continuous setting. The speed comes from the travel before
    // the dead zones. The result is an ordinary key press, so SOCD (Null
    // Bind), Key Print and everything after it see it like any other.
    key_matrix[i].key_dir = KEY_DIR_INACTIVE;
    // Only the firm point counts while the bump guard is on or a
    // neighbour much faster and deeper shadows this key (2.08)
    const bool shadowed = soul_shadow_on(i);
#if defined(MATRIX_RT_GUARD)
    intent_state[i].adc = key_matrix[i].adc_filtered;
    intent_state[i].rt_guard = matrix_rt_guard(i);
#endif
    // Echo Guard (2.11): a neighbour just struck and this key is only
    // following it: its first press waits for the echo depth
    intent_state[i].echo_min =
        soul_echo_min(i, firm, intent_state[i].pressed, now_us);
    uint8_t first = firm;
#if defined(MATRIX_FILTER2)
    // Near the top a count is more than a travel unit, the rest is the low
    // edge of the noise, and the filter is right behind the finger: one that
    // stopped a few hundredths of a millimetre short of a very shallow point
    // (up to half a millimetre) pressed the key. The first press there takes
    // a unit more, which is a count there. (Not one that comes down over its
    // speed limit: that is no finger that stops)
    if (intent_state[i].phase == INTENT_IDLE && confirm_us != MT_OVER &&
        firm - 1u < 32u) {
      first = (uint8_t)(firm + 1u);
#if defined(MATRIX_RT_GUARD_SLOW)
      // (Not read as often as on the 8000 Hz boards: also a count over its
      // noise, two on a noisy key)
      if (key_matrix[i].adc_filtered <= key_matrix[i].adc_rest_value +
                                            noise_floor[i] + 1u +
                                            (mf2_key[i].calm > MF2_LOUD))
        first = UINT8_MAX;
#endif
    }
#endif
    key_matrix[i].is_pressed = intent_step_cfm(
        &intent_state[i], soul, first, rt_off ? 0 : actuation->rt_down,
        actuation->rt_up,
        // Lowest point mode: a press stays a press until the key is back
        // near the top or Rapid Trigger lets it go, whichever point it fired
        // at (a slow press fires at the learned firm point; rising back over
        // it while held gently is no let-go)
        lp || actuation->continuous, key_matrix[i].distance,
        raw_distance, now_us, soul_bump.active || shadowed, confirm_us);
    // Proof Recorder (2.11): would the trial rule have fired this press?
    soul_trial_note(i, key_matrix[i].distance, firm);
    if (!shadowed && !MATRIX_LIVE_PASS)
      soul_bump_note(&soul_bump, &intent_state[i]);
    if (lp) {
      const lp_learned_t before = soul_lp_learned[i];
      const lp_more_t more = soul_lp_keys[i].more;
      // (4.0: with the let-go distance it plays with: Rapid Trigger's, or
      // the lift, which lets go a unit sooner)
      lp_lock(&soul_lp_keys[i], frame_lp_frozen);
      if (lp_feed(&soul_lp_keys[i], &soul_lp_learned[i], raw_distance,
                  rt_off || !actuation->rt_down
                      ? (uint8_t)(soul->it_lift - 1)
                      : actuation->rt_up ? actuation->rt_up : actuation->rt_down,
                  &intent_state[i], now_us))
        matrix_lp_changed(i, &before, &more);
      // Playing: a key down or moving down fast (a key at rest with a
      // stroke left open does not hold back the save)
      frame_lp_active |= intent_state[i].pressed || intent_state[i].run > 0;
    }
  } else
#endif
      if (bitmap_get(rapid_trigger_disabled, i) | (actuation->rt_down == 0) |
          plain) {
    // Plain key: presses at the actuation point, lets go a little above
    // it (up to 6 units, at most half the point), so travel sitting on the
    // point cannot chatter. Layer and menu keys: not before 1.0 mm.
    uint8_t ap = actuation->actuation_point;
#if defined(SOUL_SETTINGS_OFFSET)
    if (plain && ap < SOUL_PLAIN_POINT)
      ap = SOUL_PLAIN_POINT;
#endif
    const uint8_t hysteresis = (uint8_t)matrix_hysteresis(i, ap);
    key_matrix[i].key_dir = KEY_DIR_INACTIVE;
    key_matrix[i].is_pressed = key_matrix[i].is_pressed && hysteresis
                                   ? key_matrix[i].distance > ap - hysteresis
                                   : key_matrix[i].distance >= ap;
#if defined(SOUL_SETTINGS_OFFSET)
    // Release-rebound guard (2.10): just let go and back at the top, a
    // bounce is not a press
    if (!was_pressed) {
      if (key_matrix[i].distance <
          soul_rebound_need(REBOUND(i), key_matrix[i].distance, now_us))
        key_matrix[i].is_pressed = false;
    } else if (!key_matrix[i].is_pressed) {
      soul_rebound_arm(REBOUND(i), key_matrix[i].distance, now_us);
    }
#endif
  } else {
    // Rapid Trigger. Every point is reached at exactly its distance (the
    // same >= as a plain key's actuation point): the first press at the
    // actuation point, a let-go after rising rt_up, a re-press after going
    // down rt_down, and the reset below the actuation point (Continuous: at
    // the very top)
    const uint8_t d = key_matrix[i].distance;
    const uint8_t ap = actuation->actuation_point;
    const bool at_reset = actuation->continuous ? d == 0 : d < ap;
    // While pressed, the reset point has the plain key's hysteresis (up to 6
    // units, at most half the point): a finger sitting on the actuation
    // point no longer chatters between press and reset (2.10)
    const bool at_reset_down =
        at_reset && (actuation->continuous || d + matrix_hysteresis(i, ap) <= ap);
    const uint8_t rt_up =
        actuation->rt_up == 0 ? actuation->rt_down : actuation->rt_up;
#if defined(SOUL_SETTINGS_OFFSET)
    // Release-rebound guard (2.10): just let go and back at the top, a
    // bounce is not a press (a re-press from deeper is never held back)
    const uint8_t need = key_matrix[i].key_dir == KEY_DIR_DOWN
                             ? 0
                             : soul_rebound_need(REBOUND(i), d, now_us);
#else
    const uint8_t need = 0;
#endif
#if defined(MATRIX_RT_GUARD)
    // Rapid Trigger noise guard (2.10): a let-go or re-press also needs the
    // reading itself to have moved this much
    const uint16_t adc = key_matrix[i].adc_filtered;
    const uint8_t guard = matrix_rt_guard(i);
    if (key_matrix[i].key_dir == KEY_DIR_DOWN ? adc > rt_ext_adc[i]
                                              : adc < rt_ext_adc[i])
      rt_ext_adc[i] = adc;
    const bool moved_up = (uint32_t)rt_ext_adc[i] >= (uint32_t)adc + guard;
    const bool moved_down = (uint32_t)adc >= (uint32_t)rt_ext_adc[i] + guard;
#else
    const bool moved_up = true, moved_down = true;
#endif

    switch (key_matrix[i].key_dir) {
    case KEY_DIR_INACTIVE:
      if (d >= actuation->actuation_point && d > 0 && d >= need) {
        // Pressed down past actuation point
        key_matrix[i].extremum = key_matrix[i].distance;
        key_matrix[i].key_dir = KEY_DIR_DOWN;
        key_matrix[i].is_pressed = true;
#if defined(MATRIX_RT_GUARD)
        rt_ext_adc[i] = adc;
#endif
#if defined(SOUL_SETTINGS_OFFSET)
        rt_down_us[i] = now_us;
#endif
      } else
        // Not pressed. A press left by Intent Trigger, Ultra Click or Lowest
        // point mode (or the plain key logic) when they were turned off under
        // a held key ends here, not at the next full press.
        key_matrix[i].is_pressed = false;
      break;

    case KEY_DIR_DOWN:
      if (at_reset_down) {
        // Released past reset point
        key_matrix[i].extremum = key_matrix[i].distance;
        key_matrix[i].key_dir = KEY_DIR_INACTIVE;
        key_matrix[i].is_pressed = false;
#if defined(SOUL_SETTINGS_OFFSET)
        soul_rebound_arm(REBOUND(i), d, now_us);
#endif
      } else if (
#if defined(SOUL_SETTINGS_OFFSET)
          // The hold guard: a key held down lets go on a real lift only
          soul_letgo(key_matrix[i].extremum, key_matrix[i].distance, rt_up,
                     intent_state[i].speed.last, 0,
                     now_us - rt_down_us[i] >= SOUL_HOLD_US)
#else
          key_matrix[i].distance + rt_up <= key_matrix[i].extremum
#endif
          && moved_up) {
        // Released by Rapid Trigger
        key_matrix[i].extremum = key_matrix[i].distance;
        key_matrix[i].key_dir = KEY_DIR_UP;
        key_matrix[i].is_pressed = false;
#if defined(MATRIX_RT_GUARD)
        rt_ext_adc[i] = adc;
#endif
#if defined(SOUL_SETTINGS_OFFSET)
        soul_rebound_arm(REBOUND(i), d, now_us);
#endif
      } else if (key_matrix[i].distance > key_matrix[i].extremum)
        // Pressed down further
        key_matrix[i].extremum = key_matrix[i].distance;
      break;

    case KEY_DIR_UP:
      // (With the let-go's hysteresis: a key rising slowly past its point
      // that dipped back over it on noise pressed again, round 8)
      if (at_reset_down) {
        // Released past reset point
        key_matrix[i].extremum = key_matrix[i].distance;
        key_matrix[i].key_dir = KEY_DIR_INACTIVE;
        key_matrix[i].is_pressed = false;
      } else if (key_matrix[i].extremum + actuation->rt_down <=
                     key_matrix[i].distance &&
                 d >= need && moved_down) {
        // Pressed by Rapid Trigger
        key_matrix[i].extremum = key_matrix[i].distance;
        key_matrix[i].key_dir = KEY_DIR_DOWN;
        key_matrix[i].is_pressed = true;
#if defined(MATRIX_RT_GUARD)
        rt_ext_adc[i] = adc;
#endif
#if defined(SOUL_SETTINGS_OFFSET)
        rt_down_us[i] = now_us;
#endif
      } else if (key_matrix[i].distance < key_matrix[i].extremum)
        // Released further
        key_matrix[i].extremum = key_matrix[i].distance;
      break;

    default:
      break;
    }
  }
#if defined(SOUL_SETTINGS_OFFSET)
#if !defined(SOUL_NO_LOWEST)
  if (learns && !lp) {
    // 4.0: a key without early presses that learns: its actuation point and,
    // with Rapid Trigger on, its distances
    const lp_learned_t before = soul_lp_learned[i];
    const lp_more_t more = soul_lp_keys[i].more;
    const bool rt_on = !rt_off && actuation->rt_down;
#if SOUL_RTP_ON
    // (Rapid Trigger +, below, may have let the key go early in the scan
    // before: the learner goes by the usual rules' own answer)
    const bool usual = rt_on ? key_matrix[i].key_dir == KEY_DIR_DOWN
                             : key_matrix[i].is_pressed;
#else
    const bool usual = key_matrix[i].is_pressed;
#endif
    lp_lock(&soul_lp_keys[i], frame_lp_frozen);
    if (lp_feed_plain(&soul_lp_keys[i], &soul_lp_learned[i], raw_distance,
                      own_point,
                      !rt_on             ? 0
                      : actuation->rt_up ? actuation->rt_up
                                         : actuation->rt_down,
                      usual, intent_state[i].speed.last,
                      now_us - rt_down_us[i], now_us))
      matrix_lp_changed(i, &before, &more);
    frame_lp_active |= key_matrix[i].is_pressed;
  }
#endif
#if SOUL_RTP_ON
  // Rapid Trigger + (4.0): a key held on the floor may let go before the
  // rules above do, when the finger eases off it. They keep their own state
  // (intent_state, key_dir), so it is never later than them; what is reported
  // is its answer. Keys with Rapid Trigger on only.
  rtp_slot_t *const rtp = soul_rtp_key(i);
  if (rtp) {
    const bool rtp_can = !plain && !rt_off && actuation->rt_down != 0;
    // (the reading before the filter = filtered + err)
    const int32_t rtp_raw = (int32_t)key_matrix[i].adc_filtered + err;
    const bool rtp_out = rtp_step(
        rtp, (uint16_t)(rtp_raw < 0 ? 0 : rtp_raw),
        rtp_can && (intent ? key_matrix[i].is_pressed
                           : key_matrix[i].key_dir == KEY_DIR_DOWN),
        raw_distance >= 255 - 2 * SOUL_HOLD_BOTTOM, soul_rtp_live,
        soul_bump.active, now_us);
    if (rtp_can)
      key_matrix[i].is_pressed = rtp_out;
  }
#endif
  if (soul_kp.running && key_matrix[i].is_pressed != was_pressed)
    kp_logical(&soul_kp, (uint8_t)i, key_matrix[i].is_pressed,
               intent && soul_early_fire(&intent_state[i]), now_us);
#if defined(MATRIX_REPORT_FIRST)
  // A key read live has changed: its report goes out first, what is written
  // down about it comes after. (A layer or menu key looks that up: not those)
  if (matrix_live_work && !plain && key_matrix[i].is_pressed != was_pressed) {
#if SOUL_STATS
    soul_stats_change(now_us);
#endif
    bitmap_set(matrix_pressed, i, key_matrix[i].is_pressed);
    layout_key_changed = true;
    layout_column_task();
  }
#endif
  // Neighbour shadow, per-key noise, the misclick key (reading before the
  // filter = filtered + err)
  soul_scan_key(i, (uint16_t)((int32_t)key_matrix[i].adc_filtered + err),
                raw_distance, was_pressed, intent, now_us);
  if (key_matrix[i].is_pressed != was_pressed
#if defined(MATRIX_REPORT_FIRST)
      && (!matrix_live_work || plain)
#endif
  ) {
#if SOUL_STATS
    soul_stats_change(now_us);
#endif
#if defined(MATRIX_CHANGE_HOOK)
    layout_key_changed = true;
#endif
  }
#endif
#if defined(MATRIX_QUIET_KEYS)
  bitmap_set(matrix_pressed, i, key_matrix[i].is_pressed);
  if (key_matrix[i].is_pressed) {
    bitmap_set(window_pressed, i, true);
    frame_pressed = true;
  }
#if defined(MATRIX_REST_PAUSE)
  if (key_matrix[i].key_dir != KEY_DIR_INACTIVE ||
      intent_state[i].phase != INTENT_IDLE)
    bitmap_set(window_active, i, true);
#endif
  const intent_state_t *const st = &intent_state[i];
#if defined(MATRIX_LIVE)
  if (matrix_live_pass)
    // (Its turn in the scan decides whether it is quiet)
    return;
#endif
  if (key_matrix[i].is_pressed || st->run ||
      st->speed.last >= SOUL_ECHO_STRIKE_SPEED ||
      st->speed.last <= -SOUL_ECHO_STRIKE_SPEED)
    quiet[i].adc = QUIET_AWAKE;
  else
    matrix_quiet_set(i, raw_distance, now_us, soul, actuation, firm, intent,
                     plain, lp, learns, rt_off);
#if defined(MATRIX_LIVE)
  matrix_live_note(i, quiet[i].adc == QUIET_AWAKE &&
                          (key_matrix[i].is_pressed || raw_distance),
                   st->run || st->speed.last >= 16 || st->speed.last <= -16,
                   now_us, err);
#if defined(SA_USB_LOCK)
  matrix_live_fast(i, st->speed.last);
#endif
#endif
#endif
}

#if defined(MATRIX_QUIET_KEYS)
#if defined(MATRIX_LIVE_POLL)
static void matrix_scan_live(bool lowest);
#endif

/**
 * @brief Work on some keys: keys[0..n-1]
 *
 * Every key: the reading, the common movement, the filter, the rest tracking
 * window. Then the rest of the work, or for a quiet key what measures over
 * time (r7, see "Quiet keys" above).
 */
__attribute__((noinline)) static void
matrix_scan_keys(const uint8_t *keys, uint32_t n, uint32_t now_us,
                 bool lowest) {
#if defined(MATRIX_COMMON_MODE)
#if !defined(MATRIX_FILTER2)
  // (cm16 changes at the end of a frame only)
  const int32_t shift = (cm16 + 8) >> 4;
#endif
#if defined(MATRIX_LIVE)
#if defined(MATRIX_SHIFTS)
  if (sh.on)
    return;
#endif
  const int32_t step = matrix_col_step(keys, n, cm16);
#if defined(MATRIX_SHIFTS)
  if (sh.on)
    return;
#endif
  const int32_t shift = mf2_shift;
  mf2_shift += (step < 0 ? -step : step) / 4;
#else
  const int32_t step = 0;
#endif
  // Keys counted, and of those the ones under 0 (<< 16)
  uint32_t counted = 0;
#endif
  const distance_curve_t cv = curve;
  const bool store = quiet_store;
  const uint32_t noise = soul_noise_phase;
#if SOUL_EVENTS
  const uint32_t frame = soul_ev_frame;
#endif
  for (uint32_t j = 0; j < n; j++) {
#if defined(MATRIX_LIVE_POLL)
    // Ten keys take 20 us: a live reading that comes in meanwhile would miss
    // the PC's next question for them
    if ((j & 3u) == 3u && live_n)
      matrix_scan_live(lowest);
#endif
    const uint32_t i = keys[j];
    const key_state_t *km = &key_matrix[i];
    int32_t raw = matrix_analog_read((uint8_t)i);
#if defined(MATRIX_COMMON_MODE)
    // Off the common movement; keys at rest measure it for the next frame
#if defined(MATRIX_FILTER2)
    // (to 1/16 count; rounded to a whole one for the count of the keys)
    int32_t raw16 = raw * 16 - cm16 - step;
    raw16 = raw16 < 0                    ? 0
            : raw16 > ADC_MAX_VALUE * 16 ? ADC_MAX_VALUE * 16
                                         : raw16;
    raw = (raw16 + 8) >> 4;
#else
    raw -= shift;
    raw = raw < 0 ? 0 : raw > ADC_MAX_VALUE ? ADC_MAX_VALUE : raw;
#endif
    const int32_t rest = km->adc_rest_value;
    const uint32_t at =
        (uint32_t)(raw + (step + 8) / 16 - rest + MATRIX_COMMON_MODE);
    if (at - 1u < 2 * MATRIX_COMMON_MODE - 1 && rest >= 64 && !km->is_pressed) {
      cm_count[at]++;
      counted += at < MATRIX_COMMON_MODE ? 0x10001u : 1u;
    }
#endif
#if defined(MATRIX_FILTER2)
#if !defined(MATRIX_COMMON_MODE)
    const int32_t raw16 = raw * 16;
#endif
    const int32_t err = matrix_filter2(i, (uint32_t)raw16, false);
#else
    const int32_t err = matrix_filter(i, matrix_spike_gate(i, (uint16_t)raw));
#endif
    const uint32_t f = km->adc_filtered;
    quiet_t *const q = &quiet[i];
    if (f < q->min)
      q->min = (uint16_t)f;
    if (f > q->max)
      q->max = (uint16_t)f;
    if (f >= q->adc) {
      const uint32_t d = adc_to_distance((uint16_t)f, km->adc_rest_value,
                                         km->adc_bottom_out_value, cv);
      if (d - q->lo <= q->span) {
        if (store)
          soul_speed_store(&intent_state[i].speed, (uint8_t)d, now_us);
        soul_shadow.d[i] = (uint8_t)d;
#if SOUL_EVENTS
        soul_ev_pre[i][frame] = (uint8_t)d;
#endif
        if (((i + noise) & (QUIET_NOISE_EVERY - 1)) == 0 &&
            SOUL_NOISE_MEASURED(i))
          soul_noise_feed_ex(&soul_noise[i], (uint16_t)((int32_t)f + err),
                             (uint8_t)d, false, now_us, true);
#if defined(MATRIX_LIVE)
        // It may be starting to move (well over its noise, the way down, and
        // not its whole address): read it again soon, not in a scan's time.
        // What it takes to be a press stays the same
        if (err * 8 > mf2_key[i].calm ||
            mf2_key[i].trend * 3 > mf2_key[i].calm * 2)
          matrix_live_note(i, true, true, now_us, err);
#endif
        continue;
      }
    }
    matrix_scan_key(i, now_us, lowest, err);
  }
#if defined(MATRIX_COMMON_MODE)
  cm_n = (uint8_t)(cm_n + counted);
  cm_under = (uint8_t)(cm_under + (counted >> 16));
#endif
#if defined(MATRIX_LIVE) && defined(MATRIX_COMMON_MODE)
  mf2_shift = shift;
#endif
}
#elif defined(ANALOG_HAS_COLUMN_HOOK)
/**
 * @brief Work on some keys: keys[0..n-1], or keys 0..n-1 without a list
 *
 * The one place matrix_scan_key is called from, so it is built into this
 * loop once (called per key, its entry and exit cost about 22 instructions
 * a key, r6 C2)
 */
__attribute__((noinline)) static void
matrix_scan_keys(const uint8_t *keys, uint32_t n, uint32_t now_us,
                 bool lowest) {
  for (uint32_t j = 0; j < n; j++)
    matrix_scan_key(keys ? keys[j] : j, now_us, lowest);
}
#endif

#if defined(ANALOG_HAS_COLUMN_SEQ)
// Work on each column as soon as the ADC has converted it, instead of on
// the whole frame after the last column: every key is looked at about half a
// frame sooner on average, and no key waits for the columns after its own.

#define MATRIX_MAX_COLUMNS ANALOG_MAX_COLUMNS
// Columns, 0 = whole frames only
static uint8_t col_count;
// Keys by column: those of column c are col_keys[col_start[c]] up to
// col_keys[col_start[c + 1] - 1]
static uint8_t col_keys[NUM_KEYS];
static uint8_t col_start[MATRIX_MAX_COLUMNS + 1];
// Conversion count of each column last worked on
static uint32_t col_seen[MATRIX_MAX_COLUMNS];
// The column that comes next
static uint8_t col_next;
// The driver has delivered columns (until then, whole frames)
static bool col_live;
#endif

/**
 * @brief Set up the work by column (if the ADC driver can tell columns
 * apart), starting from the readings there are now
 */
MATRIX_COLD ROOM_COLD static void matrix_columns_init(void) {
#if defined(ANALOG_HAS_COLUMN_SEQ)
  col_count = 0;
  col_live = false;
  col_next = 0;
  const uint32_t n = analog_num_columns();
  if (n == 0 || n > MATRIX_MAX_COLUMNS)
    return;
  // Every key in exactly one column, or whole frames
  bitmap_t seen[M_DIV_CEIL(NUM_KEYS, 32)] = {0};
  uint8_t keys[NUM_KEYS];
  uint32_t total = 0;
  for (uint32_t c = 0; c < n; c++) {
    col_start[c] = (uint8_t)total;
    const uint32_t k = analog_column_keys(c, keys);
    for (uint32_t j = 0; j < k; j++) {
      if (keys[j] >= NUM_KEYS || bitmap_get(seen, keys[j]) || total >= NUM_KEYS)
        return;
      bitmap_set(seen, keys[j], true);
      col_keys[total++] = keys[j];
    }
    col_seen[c] = analog_column_seq(c);
  }
  // (Every key the board has: matrix_keys())
  if (total != matrix_keys())
    return;
  col_start[n] = (uint8_t)total;
  col_count = (uint8_t)n;
#endif
}

#if defined(MATRIX_LIVE)
// How long ago a reading was taken, us
static uint32_t matrix_age_us(uint32_t cycles) {
  return (board_cycle_count() - cycles) / (F_CPU / 1000000);
}

#if defined(ANALOG_LIVE_WAKE)
// Keys worked on ahead of their turn in this pass (matrix_scan_wake), while
// their column may be waiting: analog_read still gives that same reading, and
// a single wrong one must not count as two that agree
static uint32_t woke[(NUM_KEYS + 31) / 32];
static bool woke_any;

/**
 * @brief A key that was at rest has moved, and its reading came in before its
 * turn: work on it now. If it can fire, let go or start a press on it, it has
 * the whole work and is live from here on.
 */
__attribute__((noinline)) static void
matrix_scan_wake(uint32_t i, uint32_t raw16, uint32_t now_us, bool lowest) {
  woke[i / 32] |= 1u << (i & 31u);
  woke_any = true;
  const int32_t v = (int32_t)raw16 - (live_n ? live16 : cm16);
  const int32_t err = matrix_filter2(
      i, (uint32_t)M_MAX(0, M_MIN(v, ADC_MAX_VALUE * 16)), true);
  const key_state_t *const km = &key_matrix[i];
  const uint32_t f = km->adc_filtered;
  WINDOW_MIN(i) = (uint16_t)M_MIN(WINDOW_MIN(i), f);
  WINDOW_MAX(i) = (uint16_t)M_MAX(WINDOW_MAX(i), f);
  const quiet_t *const q = &quiet[i];
  if (f >= q->adc) {
    const uint32_t d =
        adc_to_distance((uint16_t)f, km->adc_rest_value,
                        km->adc_bottom_out_value, curve);
    if (d - q->lo <= q->span)
      return;
  }
  matrix_scan_key(i, now_us, lowest, err);
}
#define LIVE_LOOK true
#else
#define LIVE_LOOK live_n
#endif

#if defined(ANALOG_LIVE_FAST) && !defined(MATRIX_COMMON_MODE)
// Only the columns with keys that are read live take the long way (0 = the
// driver reads none: a live key goes with its column)
#define MATRIX_LIVE_COLUMNS 1
#endif

/**
 * @brief Live read: work on the live readings that have come in
 */
__attribute__((noinline)) static void matrix_scan_live(bool lowest) {
  analog_live_t r;
#if defined(MATRIX_REPORT_FIRST)
  matrix_live_work = true;
#endif
  while (analog_live_take(&r)) {
    const uint32_t age_us = matrix_age_us(r.cycles);
    if (age_us >= MATRIX_COLUMN_MAX_AGE_US)
      continue;
    const uint32_t now_us = soul_now_us() - age_us;
    for (uint32_t k = 0; k < r.n; k++) {
      const uint32_t i = r.key[k], j = matrix_live_index(i);
#if defined(ANALOG_LIVE_WAKE)
      if (j == live_n) {
#if defined(MATRIX_SHIFTS)
        if (!sh.on)
#endif
        matrix_scan_wake(i, r.raw16[k], now_us, lowest);
        continue;
      }
#endif
#if defined(MATRIX_SHIFTS)
      if (sh.on)
        continue;
#endif
      // (Off the list since, or older than the reading its turn worked on)
      if (j == live_n || (int32_t)(now_us - live[j].us) <= 0)
        continue;
      live_t *const v = &live[j];
#if SOUL_STATS
      soul_stats_live(v->fresh ? now_us - v->us : 0);
#endif
      const int32_t shift = mf2_shift;
      mf2_shift = live_shift;
      v->err = (int16_t)matrix_filter2(
          i, (uint32_t)M_MAX(0, M_MIN((int32_t)r.raw16[k] - live16,
                                      ADC_MAX_VALUE * 16)),
          true);
      mf2_shift = shift;
      matrix_live_follow(i, v, (int32_t)r.raw16[k] - live16, now_us);
#if defined(MT_ALONE)
      live_last_us = now_us;
#endif
      v->us = now_us;
      if (v->fresh < 255)
        v->fresh++;
      matrix_live_pass = true;
      matrix_scan_key(i, now_us, lowest, v->err);
      matrix_live_pass = false;
    }
    layout_column_task();
  }
#if defined(MATRIX_REPORT_FIRST)
  matrix_live_work = false;
#endif
}

#if defined(MATRIX_LIVE_POLL)
void matrix_live_poll(void) {
  if (live_n)
    matrix_scan_live(soul_lowest_on());
}
#endif

/**
 * @brief Live read: a column's turn. Live keys go on with their newest live
 * reading (the column's own is older or no newer), without another filter
 * step; the rest as ever.
 */
__attribute__((noinline)) static void
matrix_scan_turn(const uint8_t *keys, uint32_t n, uint32_t now_us,
                 bool lowest) {
  uint8_t other[NUM_KEYS], again[LIVE_MAX];
  uint32_t m = 0, a = 0;
#if defined(MATRIX_LIVE_POLL)
  uint32_t l = 0;
#endif
  for (uint32_t k = 0; k < n; k++) {
    const uint32_t j = matrix_live_index(keys[k]);
    if (j < live_n && live[j].fresh
#if defined(MATRIX_LIVE_TURN_US)
        // (Live readings this far apart: the column's own is one more)
        && (int32_t)(now_us - live[j].us) < MATRIX_LIVE_TURN_US
#endif
    ) {
      live[j].fresh = 0;
      again[a++] = keys[k];
#if defined(ANALOG_LIVE_WAKE)
    } else if (woke[keys[k] / 32] >> (keys[k] & 31u) & 1u) {
      // (Its newest reading has been worked on a moment ago)
#endif
    } else {
      other[m++] = keys[k];
#if defined(MATRIX_LIVE_POLL)
      if (j < live_n) {
        // (First, before matrix_scan_keys looks for a newer reading of it)
        other[m - 1u] = other[l];
        other[l++] = keys[k];
      }
#endif
    }
  }
  if (m)
    matrix_scan_keys(other, m, now_us, lowest);
#if defined(MATRIX_SHIFTS)
  if (sh.on)
    return;
#endif
  for (uint32_t k = 0; k < a; k++) {
    const uint32_t i = again[k], j = matrix_live_index(i);
    if (j == live_n)
      continue; // (another key of this column took its place just now)
    const uint16_t f = key_matrix[i].adc_filtered;
    WINDOW_MIN(i) = M_MIN(WINDOW_MIN(i), f);
    WINDOW_MAX(i) = M_MAX(WINDOW_MAX(i), f);
    matrix_scan_key(i, live[j].us, lowest, live[j].err);
  }
  matrix_live_shift(keys, n);
}

// Rapid Trigger + looks for a held key that is let go before it rises: while
// nothing moves it reads such a key as often as one that does
// (SOUL_RTP_WANTS(key), soul_rtp.h)
#if !defined(SOUL_RTP_WANTS)
#define SOUL_RTP_WANTS(key) false
#endif

/**
 * @brief Live read: tell the driver which keys, and how often
 *
 * While a key moves, or did a moment ago, the ones that are only held leave the
 * readings to it: with W and shift down the X68 HE read a key that moves every
 * third time only, and let it go 1 ms later. They are read with their column
 * meanwhile, and one that starts to rise is back at once. A key that is up and
 * on the list may just be starting: it stays. (ANALOG_LIVE_FAST: the driver
 * itself does that)
 */
MATRIX_COLD static void matrix_live_send(void) {
  live_changed = false;
  uint8_t keys[LIVE_MAX];
  uint32_t n = 0;
  bool any = false, moving = false;
#if !defined(ANALOG_LIVE_FAST)
  uint32_t busy = 0;
  const uint8_t passed = (uint8_t)((uint8_t)timer_read() - live_ms);
  live_ms += passed;
#endif
  for (uint32_t j = 0; j < live_n; j++) {
    any |= live[j].moving;
    moving |= live[j].moving || SOUL_RTP_WANTS(live_key[j]);
#if !defined(ANALOG_LIVE_FAST)
    const uint32_t left = live[j].busy;
    live[j].busy = left > passed ? (left - passed) & 0x7Fu : 0;
    busy |= live[j].busy;
#endif
  }
#if defined(ANALOG_LIVE_FAST)
  // The moving ones first, and how many: the driver reads those more often
  for (uint32_t pass = 0; pass < 2; pass++) {
    for (uint32_t j = 0; j < live_n; j++)
      if ((any ? live[j].moving : SOUL_RTP_WANTS(live_key[j])) == !pass)
        keys[n++] = live_key[j];
    if (!pass)
      analog_live_fast(n);
  }
#else
  (void)any;
#if defined(SA_USB_LOCK)
  // The fast ones, a bit each from bit 8 on: the driver reads them in step with
  // the PC. None with another one on its way, which would be read less often
  uint32_t fast = 0;
  bool slow = false;
#endif
  for (uint32_t j = 0; j < live_n; j++) {
    if (busy && !live[j].busy && key_matrix[live_key[j]].is_pressed)
      continue;
#if defined(SA_USB_LOCK)
    slow |= live[j].moving && !live[j].fast;
    fast |= (uint32_t)live[j].fast << (8 + n);
#endif
    keys[n++] = live_key[j];
  }
#endif
#if defined(SA_USB_LOCK)
  analog_live_set(keys, n, (moving ? 1u : 2u) | (slow ? 0 : fast));
#else
#if defined(SA_LIVE_EVEN)
  // (More keys down than fingers: a hand or the desk. The main loop of the
  // slower chips has enough to do with them)
  uint32_t down = 0;
  for (uint32_t w = 0; w < M_ARRAY_SIZE(matrix_pressed); w++)
    for (uint32_t bits = matrix_pressed[w]; bits; bits &= bits - 1)
      down++;
  if (down > 12)
    n = 0;
#endif
  analog_live_set(keys,
#if defined(MATRIX_LIVE_SWITCH)
                  // ("Always reading" turned off in the program)
                  soul_settings->live_off ? 0 :
#endif
                  n,
                  moving ? MATRIX_LIVE_EVERY_MOVING : MATRIX_LIVE_EVERY_HELD);
#endif
}
#endif

#if defined(ANALOG_HAS_COLUMN_SEQ)
/**
 * @brief Work on the columns converted since the last call, in order
 *
 * @return Whether there was a new column
 */
static bool matrix_scan_columns(void) {
  bool any = false;
#if defined(SOUL_SETTINGS_OFFSET)
  const bool lowest = soul_lowest_on();
  const uint32_t per_us = F_CPU / 1000000;
#else
  const bool lowest = false;
#endif
  if (analog_column_seq(col_next) - col_seen[col_next] >= 2) {
    // The main loop fell a frame or more behind (a flash erase, USB): start
    // after the newest column, so the columns go in the order they were read
    const uint32_t now = board_cycle_count();
    uint32_t newest = col_next, newest_age = UINT32_MAX;
    for (uint32_t c = 0; c < col_count; c++) {
      const uint32_t age = now - analog_column_cycles(c);
      if (age < newest_age) {
        newest_age = age;
        newest = c;
      }
    }
    col_next = (uint8_t)(newest + 1 == col_count ? 0 : newest + 1);
    if (col_next != 0)
      // The frame starts here: without a start, the bump guard counted
      // the fast keys of two part frames as one (and could trip for 40 ms)
      // and the neighbour shadow was a frame old (2.10)
      matrix_frame_begin();
  }
#if defined(ANALOG_LIVE_WAKE)
  // The one waited for is not in but another is: go there. (After a stop of
  // just under a frame it would wait here for column 0 for good, and then
  // work on all of them at once, every time)
  static uint32_t none_at;
  if (analog_column_seq(col_next) == col_seen[col_next] &&
      analog_columns_done() != none_at) {
    none_at = analog_columns_done();
    const uint32_t now = board_cycle_count();
    uint32_t oldest_age = 0;
    for (uint32_t c = 0; c < col_count; c++) {
      const uint32_t age = now - analog_column_cycles(c);
      if (analog_column_seq(c) != col_seen[c] && age >= oldest_age) {
        oldest_age = age;
        col_next = (uint8_t)c;
        none_at--; // (more may be waiting: look again)
      }
    }
  }
#endif
#if defined(ANALOG_LIVE_WAKE)
  if (woke_any) {
    // (Since then every column that is waiting has got new readings)
    memset(woke, 0, sizeof(woke));
    woke_any = false;
  }
#define TURN_LOOK (live_n || woke_any)
#else
#define TURN_LOOK live_n
#endif
  // At most one frame: a column converted twice since is still worked on
  // once, with its newest readings
  for (uint32_t n = 0; n < col_count; n++) {
#if defined(MATRIX_LIVE)
    if (LIVE_LOOK)
      matrix_scan_live(lowest);
#endif
    const uint32_t c = col_next;
    const uint32_t seq = analog_column_seq(c);
    if (seq == col_seen[c])
      break;
    col_seen[c] = seq;
    any = true;
    if (c == 0)
      matrix_frame_begin();
    uint32_t now_us = 0;
#if defined(SOUL_SETTINGS_OFFSET)
    // Intent Trigger speeds use when the column was read, not when the main
    // loop got to it (the lighting or USB can hold it up)
    now_us = soul_now_us();
    const uint32_t age_us =
        (board_cycle_count() - analog_column_cycles(c)) / per_us;
    if (age_us < MATRIX_COLUMN_MAX_AGE_US)
      now_us -= age_us;
#endif
#if defined(MATRIX_LIVE)
    col_now = (uint8_t)c;
#if defined(MATRIX_LIVE_COLUMNS)
    if (live_n && analog_live_columns() >> c & 1u)
#else
    if (TURN_LOOK)
#endif
      matrix_scan_turn(&col_keys[col_start[c]],
                       (uint32_t)(col_start[c + 1] - col_start[c]), now_us,
                       lowest);
    else
#endif
#if defined(ANALOG_HAS_COLUMN_HOOK) || defined(MATRIX_QUIET_KEYS)
    matrix_scan_keys(&col_keys[col_start[c]],
                     (uint32_t)(col_start[c + 1] - col_start[c]), now_us,
                     lowest);
#else
    for (uint32_t j = col_start[c]; j < col_start[c + 1]; j++)
      matrix_scan_key(col_keys[j], now_us, lowest);
#endif
#if defined(SOUL_SETTINGS_OFFSET) && SOUL_STATS
    soul_stats_columns(1);
#endif
#if defined(MATRIX_CHANGE_HOOK)
    // A key of this column changed: its report goes out now, not after the
    // rest of the scan (r7, src/layout.c)
    layout_column_task();
#endif
    if (c == col_count - 1u)
      matrix_frame_end();
#if defined(ANALOG_HAS_PACE)
    analog_column_worked(c);
#endif
#if defined(MATRIX_LIVE)
    // (Once a scan in any case: the driver may have started afresh)
    if (live_changed || c == 0)
      matrix_live_send();
#endif
    col_next = (uint8_t)(c + 1 == col_count ? 0 : c + 1);
  }
#if defined(MATRIX_LIVE_ROUNDS)
  // Nothing else to do: keep looking at the live readings, so that one waits
  // less than it does for the rest of the main loop
  if (!any)
    for (uint32_t n = 1; n < MATRIX_LIVE_ROUNDS; n++)
      matrix_scan_live(lowest);
#endif
  return any;
}
#endif

#if defined(ANALOG_HAS_COLUMN_HOOK)
// The STATS pass was counted in this main-loop pass already (by the first
// matrix_column_hook in analog_task, before any key of the pass)
#if defined(SOUL_SETTINGS_OFFSET) && SOUL_STATS
static bool pass_counted;
#endif

void matrix_column_hook(void) {
  // (0 while calibrating: matrix_recalibrate)
  if (!col_count)
    return;
#if defined(SOUL_SETTINGS_OFFSET) && SOUL_STATS
  if (!pass_counted) {
    soul_stats_pass();
    pass_counted = true;
  }
#endif
  if (matrix_scan_columns())
    col_live = true;
}
#endif

#if defined(ANALOG_HAS_KEY_RELEASE)
/**
 * @brief Start a key again at a rest reading: not pressed, nothing under way
 */
MATRIX_COLD static void matrix_key_at_rest(uint32_t i, uint16_t rest) {
  key_matrix[i].adc_rest_value = rest;
  key_matrix[i].adc_bottom_out_value = matrix_bottom_out_value(i, rest);
  const uint8_t calm = mf2_key[i].calm;
  matrix_filter_seed(i, rest);
  mf2_key[i].calm = calm;
  if (key_matrix[i].is_pressed)
    layout_key_changed = true;
  key_matrix[i].is_pressed = false;
  key_matrix[i].key_dir = KEY_DIR_INACTIVE;
  key_matrix[i].distance = key_matrix[i].extremum = 0;
  intent_state[i] = (intent_state_t){0};
  bitmap_set(matrix_pressed, i, false);
  quiet[i].adc = QUIET_AWAKE;
  WINDOW_MIN(i) = UINT16_MAX;
  WINDOW_MAX(i) = 0;
  matrix_live_note(i, false, false, 0, 0);
}

void matrix_release_key(uint8_t key) {
  matrix_key_at_rest(key, key_matrix[key].adc_rest_value);
}

void matrix_rest_here(uint8_t key, uint16_t rest) {
  boot_rest[key] = rest;
  rest_is[key] = 0;
  matrix_key_at_rest(key, rest);
}

void matrix_mirror_key(uint8_t key) {
  boot_rest[key] = ADC_MAX_VALUE - boot_rest[key];
  matrix_key_at_rest(key, ADC_MAX_VALUE - key_matrix[key].adc_rest_value);
}
#endif

uint16_t matrix_key_rest(uint8_t key) {
  return key < NUM_KEYS ? key_matrix[key].adc_rest_value : 0;
}

uint8_t matrix_key_travel(uint8_t key) {
  if (key >= NUM_KEYS)
    return 255;
  // Rest is the low edge of the noise, so a resting reading often sits a
  // little above adc_rest_value and matrix_distance is not 0. The key path
  // treats a reading inside the noise floor as travel 0 (matrix_in_noise).
  // Rest-trust uses that same rest at 0.
  const uint8_t raw = matrix_distance(key, key_matrix[key].adc_filtered);
#if defined(MATRIX_NOISE_FLOOR)
  if (matrix_in_noise(key, key_matrix[key].distance == 0))
    return 0;
#endif
  return raw;
}

uint8_t matrix_key_rest_is(uint8_t key) {
  return key < NUM_KEYS ? rest_is[key] : 0;
}

uint32_t matrix_key_count(void) { return matrix_keys(); }

#if defined(ANALOG_HAS_HEALTH)
/**
 * @brief The ADC has stopped delivering: let go of every key
 *
 * Every reading is stale, so a key held when the frames stopped would stay
 * held for as long as they stay away. Once frames come back, a key still
 * down presses again like any new press.
 */
MATRIX_COLD static void matrix_release_stale(void) {
#if defined(MATRIX_QUIET_KEYS)
  memset(matrix_pressed, 0, sizeof(matrix_pressed));
#endif
#if defined(MATRIX_LIVE)
  live_n = 0;
#endif
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    key_matrix[i].is_pressed = false;
    key_matrix[i].key_dir = KEY_DIR_INACTIVE;
    key_matrix[i].extremum = key_matrix[i].distance;
#if defined(SOUL_SETTINGS_OFFSET)
    const soul_speed_t speed = intent_state[i].speed;
    intent_state[i] = (intent_state_t){0};
    intent_state[i].speed = speed;
#endif
  }
}
#endif

bool matrix_scan(void) {
  // Rest-trust watches the rest records once a scan, until rest is trusted
  soul_rest_task();
#if defined(SOUL_SETTINGS_OFFSET) && SOUL_STATS
#if defined(ANALOG_HAS_COLUMN_HOOK)
  if (!pass_counted)
    soul_stats_pass();
  pass_counted = false;
#else
  soul_stats_pass();
#endif
#endif
#if defined(ANALOG_HAS_COLUMN_HOOK)
  // The driver has stopped reading by column (its wiring was forgotten):
  // whole frames from now on, so every key sees its new reading
  if (col_count && analog_num_columns() != col_count) {
    col_count = 0;
    col_live = false;
  }
#endif
#if defined(ANALOG_HAS_HEALTH)
  static bool released;
  if (analog_stalled()) {
    if (!released)
      matrix_release_stale();
    released = true;
    return false;
  }
  released = false;
#endif
#if defined(ANALOG_HAS_COLUMN_SEQ)
  if (col_count) {
    if (matrix_scan_columns()) {
      col_live = true;
      return true;
    }
    if (col_live)
      return false;
    // No column has come in yet (or the driver only counts frames): whole
    // frames until one does
  }
#endif
  // Nothing new from the ADC: the keys keep their state, and everything timed
  // from the key travel (filter, Rapid Trigger, Intent Trigger speeds) only
  // sees real frames, whatever the speed of the main loop
  if (!matrix_take_frame())
    return false;

  matrix_frame_begin();
#if defined(SOUL_SETTINGS_OFFSET)
  const uint32_t now_us = soul_now_us();
  // Lowest point mode: every key plays with what it has learned
  const bool lowest = soul_lowest_on();
#else
  const uint32_t now_us = 0;
  const bool lowest = false;
#endif
  const uint32_t keys = matrix_keys();
#if defined(MATRIX_QUIET_KEYS)
  uint8_t all[NUM_KEYS];
  for (uint32_t i = 0; i < keys; i++)
    all[i] = (uint8_t)i;
  matrix_scan_keys(all, keys, now_us, lowest);
#elif defined(ANALOG_HAS_COLUMN_HOOK)
  matrix_scan_keys(NULL, keys, now_us, lowest);
#else
  for (uint32_t i = 0; i < keys; i++)
    matrix_scan_key(i, now_us, lowest);
#endif
#if defined(SOUL_SETTINGS_OFFSET) && SOUL_STATS
  // A whole frame at once: every column in it (1 for a driver without
  // columns)
#if defined(ANALOG_HAS_COLUMN_SEQ)
  soul_stats_columns(analog_num_columns() ? analog_num_columns() : 1);
#else
  soul_stats_columns(1);
#endif
#endif
  matrix_frame_end();
  return true;
}

#if defined(BOOTMAGIC_KEY)
MATRIX_COLD ROOM_COLD void matrix_bootmagic(void) {
  // (On a board-block build the key comes from the block)
  if (BOOTMAGIC_KEY >= NUM_KEYS)
    return;
#if defined(BOOTMAGIC_REL_MARGIN)
  // Compare with the other keys' rest level, so the check does not depend on
  // this board's absolute sensor levels
  // Only keys in use: on a board-block build the unused key slots read 0,
  // and counting them dragged the average down until Esc at rest looked
  // held (every start went to the updater)
  uint32_t sum = 0, n = 0;
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    if (i != BOOTMAGIC_KEY && key_matrix[i].adc_rest_value != 0) {
      sum += key_matrix[i].adc_rest_value;
      n++;
    }
  if (n < 2)
    return;
  const uint32_t avg_rest = sum / n;
  if (key_matrix[BOOTMAGIC_KEY].adc_filtered >= avg_rest + BOOTMAGIC_REL_MARGIN)
#else
  if (key_matrix[BOOTMAGIC_KEY].adc_filtered >= BOOTMAGIC_MIN_ADC)
#endif
    // Held while plugging in. Release it before the bootloader takes over;
    // a replug starts the firmware again.
    board_enter_bootloader();
}
#endif

void matrix_disable_rapid_trigger(uint8_t key, bool disable) {
  bitmap_set(rapid_trigger_disabled, key, disable);
}

#if defined(SA_CHAIN)
__attribute__((optimize("Os"))) bool matrix_still(void) {
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    if (key_matrix[i].is_pressed ||
        key_matrix[i].distance >= MATRIX_REST_TRACK_MAX_DISTANCE)
      return false;
  return true;
}
#endif

#if defined(SOUL_SETTINGS_OFFSET)
// A set point moved to where the same real depth reads now
static uint8_t matrix_travel_map(const uint8_t *map, uint8_t v) {
  return v ? M_MAX(map[v], 1) : 0;
}

/**
 * @brief Command 0xBD: the switches' curve and travel
 *
 * [1] 0 read, 1 set: [2] curve (k in eighths, 8.., 0 = the standard one)
 * [3] full travel (20 um, 100..250, 0 = 4.0 mm) [4] 1 = keep every key's
 * depths where the finger knows them (their numbers change), 0 = keep the
 * numbers. Answer: [1] curve [2] travel [3] 1 = [4] is known here
 */
MATRIX_COLD ROOM_COLD bool matrix_travel_command(const uint8_t *in,
                                                 uint8_t *out) {
  const uint8_t to[2] = {in[2], in[3]};
  if (in[1] > 1 || (in[1] && ((to[0] && to[0] < 8) ||
                              (to[1] && (to[1] < 100 || to[1] > 250)))))
    return false;
  bool ok = true;
  if (in[1]) {
    if (in[4] && to[0] != soul_settings->switch_curve) {
      // Where each travel of the old curve is on the new one
      uint8_t d[2] = {0, 0}, map[256];
      const distance_curve_t c[2] = {
          distance_curve(soul_settings->switch_curve), distance_curve(to[0])};
      for (uint32_t n = 0, v = 0; n < DISTANCE_LUT_SIZE; n++) {
        for (uint32_t j = 0; j < 2; j++)
          d[j] = distance_at(c[j], n);
        for (; v <= d[0]; v++)
          map[v] = d[1];
      }
      for (uint32_t p = 0; p < NUM_PROFILES; p++)
        for (uint32_t i = 0; i < NUM_KEYS; i++) {
          actuation_t a = eeconfig->profiles[p].actuation_map[i];
          a.actuation_point = matrix_travel_map(map, a.actuation_point);
          ok &= EECONFIG_WRITE(profiles[p].actuation_map[i], &a);
          soul_key_t k = soul_settings->keys[p][i];
          // (Its speed near the top changes as much as the depth does)
          const uint32_t speed =
              k.it_point
                  ? ((uint32_t)k.it_speed * map[k.it_point] + k.it_point / 2) /
                        k.it_point
                  : k.it_speed;
          k.it_speed = (uint8_t)M_MIN(M_MAX(speed, 1), 255);
          k.it_point = matrix_travel_map(map, k.it_point);
          k.top_dz = matrix_travel_map(map, k.top_dz);
          ok &= wear_leveling_write(SOUL_SETTINGS_OFFSET +
                                        offsetof(soul_settings_t, keys[p][i]),
                                    &k, sizeof(k));
        }
      for (uint32_t i = 0; i < NUM_KEYS; i++) {
        lp_learned_t *const l = &soul_lp_learned[i];
        l->firm = matrix_travel_map(map, l->firm);
        l->rest = matrix_travel_map(map, l->rest);
      }
      soul_lp_dirty = true;
    }
    ok &= wear_leveling_write(SOUL_SETTINGS_OFFSET +
                                  offsetof(soul_settings_t, switch_curve),
                              to, sizeof(to));
    matrix_curve_load();
  }
  out[1] = soul_settings->switch_curve;
  out[2] = soul_settings->switch_travel;
  out[3] = 1;
  return ok;
}
#endif
