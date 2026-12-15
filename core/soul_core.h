/*
 * Soul 68 HE: our own key features, written for this project.
 *
 *   - Dead zones: a top zone where small movements count as "not pressed"
 *     and a bottom zone where anything counts as fully pressed.
 *   - Intent Trigger (carried over from Soul Mouse): a key fires at a
 *     shallow "intent point" only when it moves down fast (a deliberate
 *     press). A resting finger that sinks slowly has to reach the key's
 *     normal (firm) actuation point. A quick lift releases early; a steady
 *     hold stays pressed. If many keys move fast at the same moment (the desk
 *     or the board was knocked), only the firm point counts for a short time.
 *   - Ultra Click: Intent Trigger with the intent point locked at 0.10 mm.
 *   - Key Print: the board watches how you press each key (how deep, how
 *     fast down and up, how much the key wobbles at rest, how long you hold,
 *     how much opposite keys like A and D overlap when you change direction)
 *     and works out settings for every key from that, on the board itself.
 *
 * Portable C with no hardware access, so it runs in host tests too.
 * Units: key travel 0-255 (0 = at rest, 255 = bottomed out), time in
 * microseconds. On a 3.5 mm switch one travel unit is about 0.0137 mm.
 *
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, like the firmware it
 * is built into.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#if !defined(SOUL_NUM_KEYS)
#if defined(NUM_KEYS)
#define SOUL_NUM_KEYS NUM_KEYS
#else
#define SOUL_NUM_KEYS 68
#endif
#endif
#if !defined(SOUL_NUM_PAIRS)
#define SOUL_NUM_PAIRS 4
#endif

//--------------------------------------------------------------------+
// Per-key settings (saved on the board, one table per profile)
//--------------------------------------------------------------------+

enum {
  // Intent Trigger on for this key
  SOUL_KEY_INTENT = 1u << 0,
  // Key Print watches this key
  SOUL_KEY_PRINT = 1u << 1,
  // Ultra Click: Intent Trigger on, intent point locked at 0.10 mm
  SOUL_KEY_ULTRA = 1u << 2,
  SOUL_KEY_FLAGS = 0x07,
};

// Full key travel in micrometres, for the fixed Ultra Click point. 4.0 mm is
// the usual Hall-effect switch travel; the board's config.h can change it.
#if !defined(SOUL_TRAVEL_UM)
#define SOUL_TRAVEL_UM 4000
#endif
#define SOUL_ULTRA_UM 100
#define SOUL_ULTRA_POINT ((255 * SOUL_ULTRA_UM + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)

typedef struct __attribute__((packed)) {
  uint8_t flags;
  // Top dead zone: travel at or below this reads as 0
  uint8_t top_dz;
  // Bottom dead zone: travel at or above (255 - bottom_dz) reads as 255
  uint8_t bottom_dz;
  // Intent Trigger: downward speed that counts as a deliberate press, in travel
  // units per millisecond (6 = about 0.08 mm/ms)
  uint8_t it_speed;
  // Intent Trigger: least travel before a fast press may fire
  uint8_t it_point;
  // Intent Trigger: lift this far, quickly, to release early (and push back
  // down this far to press again)
  uint8_t it_lift;
} soul_key_t;

_Static_assert(sizeof(soul_key_t) == 6, "soul_key_t is 6 bytes on the wire");

// What a key starts with after a flash or factory reset (a board's config.h
// can change it)
#if !defined(SOUL_DEFAULT_FLAGS)
#define SOUL_DEFAULT_FLAGS SOUL_KEY_PRINT
#endif

#define SOUL_KEY_DEFAULT                                                       \
  {.flags = SOUL_DEFAULT_FLAGS, .top_dz = 0, .bottom_dz = 0, .it_speed = 6,        \
   .it_point = 8, .it_lift = 8}

// Apply the dead zones to a raw travel reading
uint8_t soul_dead_zone(const soul_key_t *k, uint8_t distance);

//--------------------------------------------------------------------+
// Speed tracker (shared by Intent Trigger and Key Print)
//--------------------------------------------------------------------+

#define SOUL_SPEED_WINDOW 4
// Samples closer together than this are not stored (the last speed is
// returned), so a main loop that runs much faster than the ADC refresh does
// not fill the window with copies of one reading
#define SOUL_SPEED_MIN_DT_US 250u

typedef struct {
  uint32_t t[SOUL_SPEED_WINDOW];
  uint8_t d[SOUL_SPEED_WINDOW];
  uint8_t head;
  uint8_t count;
  uint8_t stored; // counts stored samples (wraps), so callers see new ones
  int32_t last;
} soul_speed_t;

// Add a sample, return the speed over the window in travel units per ms x16
// (positive = going down)
int32_t soul_speed_feed(soul_speed_t *s, uint8_t distance, uint32_t now_us);

//--------------------------------------------------------------------+
// Intent Trigger
//--------------------------------------------------------------------+

typedef enum {
  INTENT_IDLE = 0,
  INTENT_DOWN,
  INTENT_LIFTED,
} intent_phase_t;

// A fast press must be over the speed limit on this many samples in a row
// (about 0.5 ms), so one noisy reading cannot fire a key
#define INTENT_RUN 2

typedef struct {
  soul_speed_t speed;
  uint8_t phase;
  uint8_t extremum;
  uint8_t run;  // samples in a row over the speed limit
  uint8_t seen; // last speed sample looked at
  bool pressed;
  bool fast;      // moving down fast, not pressed yet (for the bump guard)
  bool by_intent; // the current press fired at the intent point
  // After a let-go: the key has sat still under the intent point since
  // still_us (it goes back to idle after INTENT_REARM_US)
  bool still;
  uint32_t still_us;
} intent_state_t;

// After a let-go the key is ready for a fresh press (idle) once it is back
// under the intent point and has sat still there this long, so a little drift
// at rest cannot leave it half pressed
#define INTENT_REARM_US 100000u
// "Still": slower than this, units/ms x16 (1 unit/ms)
#define INTENT_STILL_SPEED 16

bool soul_intent_on(const soul_key_t *k);
// The shallow point a fast press fires at (fixed for Ultra Click)
uint8_t soul_intent_point(const soul_key_t *k);

// Step one key. `actuation` is the key's normal (firm) actuation point, which
// still fires a slow press. With `block` set only the firm point counts.
// Returns whether the key is pressed. (`distance` is both the travel after
// dead zones and the one speed is taken from.)
bool intent_step(intent_state_t *st, const soul_key_t *k, uint8_t actuation,
                 uint8_t distance, uint32_t now_us, bool block);

// The same, for a key that also has Rapid Trigger on. Intent Trigger still
// decides the first press (fast = intent point, slow = firm point). Once the
// key is down, Rapid Trigger's distances take over: it lets go after rising
// `rt_up` from its deepest point and presses again after going down `rt_down`
// from its highest point, at any speed (strictly more than the distance, like
// libhmk's Rapid Trigger). With `continuous` it runs until the key is back
// near the top; without, it stops (released, idle) once the key rises back
// over the point the press fired at, like libhmk's reset at the actuation
// point. rt_down 0 = no Rapid Trigger (Intent Trigger's own quick lift).
// `distance` is the travel after dead zones (every point is compared with
// it); `raw` the travel before them, which the speed is taken from (a top dead
// zone makes the travel jump, which is not a fast press).
bool intent_step_rt(intent_state_t *st, const soul_key_t *k, uint8_t actuation,
                    uint8_t rt_down, uint8_t rt_up, bool continuous,
                    uint8_t distance, uint8_t raw, uint32_t now_us,
                    bool block);

//--------------------------------------------------------------------+
// Bump guard: many keys moving fast at once = the board was knocked
//--------------------------------------------------------------------+

#if !defined(SOUL_BUMP_KEYS)
#define SOUL_BUMP_KEYS 5
#endif
#if !defined(SOUL_BUMP_US)
#define SOUL_BUMP_US 40000u
#endif

typedef struct {
  // While tripped: when it ends. Otherwise kept at the time of the last scan,
  // so the 32-bit clock wrapping can never make it look tripped
  uint32_t until_us;
  uint8_t count;
  bool active;
  uint16_t trips; // times it has tripped since boot (shown in the app)
} soul_bump_t;

// Once per scan: begin, note every Intent Trigger key after its step, end
void soul_bump_begin(soul_bump_t *b, uint32_t now_us);
void soul_bump_note(soul_bump_t *b, const intent_state_t *st);
void soul_bump_end(soul_bump_t *b, uint32_t now_us);

//--------------------------------------------------------------------+
// Key Print
//--------------------------------------------------------------------+

typedef struct {
  // Sums for averages (count in `strokes`)
  uint32_t sum_depth;
  uint32_t sum_depth_sq;
  uint32_t sum_down;   // peak downward speed, units/ms x16
  uint32_t sum_up;     // peak upward speed, units/ms x16
  uint32_t sum_hold_ms;
  uint16_t strokes;
  // Largest travel seen while the key was at rest (sensor wobble and
  // resting fingers): only learned under KP_WOBBLE_MAX, once the key has
  // stayed that low for KP_WOBBLE_US (low_us = since when)
  uint8_t rest_wobble;
  bool low;
  uint32_t low_us;
  // Stroke in progress
  bool in_stroke;
  uint8_t peak;
  int32_t peak_down;
  int32_t peak_up;
  uint32_t stroke_start_us;
  soul_speed_t speed;
  // Intent Trigger, learned together: presses that fired at the intent point,
  // and of those the ones whose stroke stayed shallow (likely not meant)
  uint16_t intent_fires;
  uint16_t shallow_fires;
  bool stroke_intent;
  // Strokes that never fired (the key went down and back up without a
  // press): brushes from a resting finger, or taps that stopped short
  bool stroke_fired;
  uint16_t unfired;
  uint8_t unfired_max;
  uint32_t sum_unfired;
} kp_key_t;

typedef struct {
  uint8_t a, b;      // key indexes, 255 = unused
  uint16_t changes;  // direction changes seen (one released, the other pressed)
  uint16_t overlaps; // of those, both were down at the same time
  uint32_t sum_overlap_ms;
  uint32_t sum_gap_ms;
  uint8_t pending; // key pressed while its partner was still down, 255 = none
} kp_pair_t;

typedef struct {
  bool running;
  uint32_t started_us;
  // Time recorded, kept by kp_tick so it does not wrap with the 32-bit
  // microsecond clock (71.6 min)
  uint32_t clock_us; // last tick
  uint32_t elapsed_ms;
  uint32_t elapsed_rem_us;
  kp_key_t keys[SOUL_NUM_KEYS];
  kp_pair_t pairs[SOUL_NUM_PAIRS];
  // Logical press state and times, for the pair overlap
  uint32_t press_us[SOUL_NUM_KEYS];
  uint32_t release_us[SOUL_NUM_KEYS];
  bool down[SOUL_NUM_KEYS];
} key_print_t;

// Summary per key, as sent to the app (10 bytes)
typedef struct __attribute__((packed)) {
  uint16_t strokes;
  uint8_t depth;       // average deepest travel
  uint8_t depth_sd;    // how much that varies (standard deviation)
  uint8_t down_speed;  // average peak speed down, units/ms
  uint8_t up_speed;    // average peak speed up, units/ms
  uint8_t rest_wobble; // largest travel at rest
  uint8_t hold_ms_4;   // average hold time / 4 ms
  uint8_t intent_fires;  // presses fired at the intent point (max 255)
  uint8_t shallow_fires; // of those, stroke stayed shallow (max 255)
} kp_summary_t;

_Static_assert(sizeof(kp_summary_t) == 10, "kp_summary_t is 10 bytes on the wire");

enum {
  // The key is steady enough at rest for Ultra Click
  KP_SUGGEST_ULTRA_OK = 1u << 0,
  // Too many shallow intent fires: the speed limit was raised
  KP_SUGGEST_INTENT_STRICTER = 1u << 1,
};

// Settings Key Print works out for a key (7 bytes)
typedef struct __attribute__((packed)) {
  uint8_t actuation;
  uint8_t rt_down;
  uint8_t rt_up;
  uint8_t it_speed;
  uint8_t it_point;
  uint8_t it_lift;
  uint8_t flags; // KP_SUGGEST_*
  uint8_t top_dz;    // hides the finger's rest wobble
  uint8_t bottom_dz; // bottomed-out bounce reads as fully down
} kp_suggestion_t;

_Static_assert(sizeof(kp_suggestion_t) == 9, "kp_suggestion_t is 9 bytes on the wire");

// SOCD advice for a pair of opposite keys (from how they overlap)
enum {
  KP_SOCD_NONE = 0,    // they rarely overlap: no SOCD needed
  KP_SOCD_LAST = 1,    // short overlaps (rolling): last input wins
  KP_SOCD_DEEPER = 2,  // long overlaps: the key pressed deeper wins
  KP_SOCD_UNKNOWN = 255,
};
#define KP_PAIR_MIN_CHANGES 8
uint8_t kp_pair_socd(const kp_pair_t *p);

// Least strokes before a key gets its own suggestion
#define KP_MIN_STROKES 8

// Rest wobble is learned only under this travel (about 0.3 mm) and only
// after the key has stayed under it this long
#define KP_WOBBLE_MAX 20
#define KP_WOBBLE_US 50000u

void kp_init(key_print_t *kp);
void kp_start(key_print_t *kp, uint32_t now_us);
void kp_stop(key_print_t *kp);
// Keep the recording time: call often (every scan); gaps over 71 min are lost
void kp_tick(key_print_t *kp, uint32_t now_us);
// Seconds recorded since kp_start (0 when not running)
uint32_t kp_elapsed_s(const key_print_t *kp);
void kp_set_pair(key_print_t *kp, uint8_t slot, uint8_t a, uint8_t b);
// Feed one travel sample (after dead zones)
void kp_feed(key_print_t *kp, uint8_t key, uint8_t distance, uint32_t now_us);
// Feed a change of the key's logical state (what the PC sees). `by_intent`:
// the press fired at the Intent Trigger point
void kp_logical(key_print_t *kp, uint8_t key, bool pressed, bool by_intent,
                uint32_t now_us);
void kp_summary(const key_print_t *kp, uint8_t key, kp_summary_t *out);

// Strokes that did not fire, as sent to the app (4 bytes): how many, the
// deepest one and their average depth
typedef struct __attribute__((packed)) {
  uint16_t count;
  uint8_t deepest;
  uint8_t average;
} kp_unfired_t;

_Static_assert(sizeof(kp_unfired_t) == 4, "kp_unfired_t is 4 bytes on the wire");
void kp_unfired(const key_print_t *kp, uint8_t key, kp_unfired_t *out);
// Returns false when the key has too few strokes (out gets safe defaults)
bool kp_suggest(const key_print_t *kp, uint8_t key, kp_suggestion_t *out);

//--------------------------------------------------------------------+
// Lowest point mode
//
// One switch for a whole profile: every key fires at the lowest point
// (Ultra Click, 0.10 mm) when pressed fast, and the board learns each key on
// its own while you play, so there is nothing to set per key. It works like a
// thermostat on the rate of misclicks, in small, even steps:
//   - a press that fires at the lowest point, stays shallow (under 0.6 mm and
//     well above how deep you usually press) and was only just fast enough to
//     fire is a misclick; so is a slow press that fires at the firm point and
//     goes barely past it. A press held over LP_HOLD_US is never a misclick.
//   - two misclicks of one kind within the last LP_WINDOW presses tighten the
//     key one step (speed limit +1, or firm point a little deeper); one alone
//     does nothing
//   - every LP_LOOSEN_AFTER clean presses in a row loosen it one step
//   - every LP_DECAY_EVERY presses it also drifts one step back towards the
//     defaults, so nothing stays stuck far from them
//   - small slow movements at rest (a resting finger, sensor wobble) that go
//     back up without firing, or that sit still for LP_STILL_US, set the key's
//     top dead zone (and the lowest point sits just under it)
// The learned values are kept on the keyboard. A twitch that moves exactly
// like a real press cannot be told apart from one.
//--------------------------------------------------------------------+

// What is learned per key and kept on the keyboard (3 bytes)
typedef struct __attribute__((packed)) {
  uint8_t speed; // speed limit for a fast press, units/ms
  uint8_t firm;  // firm point for a slow press
  uint8_t rest;  // largest movement at rest = top dead zone
} lp_learned_t;

_Static_assert(sizeof(lp_learned_t) == 3, "lp_learned_t is 3 bytes on the wire");

// Values saved by older firmware outside these bounds are clamped into them
// the first time the key is played (and saved again)
#define LP_SPEED_DEFAULT 6
#define LP_SPEED_MIN 4
#define LP_SPEED_MAX 12
// About 0.6 mm (default), 0.4 mm (least) and 0.8 mm (most) on a 4 mm switch
#define LP_FIRM_DEFAULT ((255 * 600 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)
#define LP_FIRM_MIN ((255 * 400 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)
#define LP_FIRM_MAX ((255 * 800 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)
#define LP_FIRM_STEP 3
// A slow press that goes less than this past the firm point stayed shallow
// (about 0.2 mm)
#define LP_FIRM_MARGIN 14
// A fast press deeper than this (0.6 mm) is never a misclick
#define LP_SHALLOW_MAX LP_FIRM_DEFAULT
// Rest movement taken as wobble, at most about 0.3 mm
#define LP_REST_MAX 20
#define LP_REST_STEP 2
// A stroke that has not fired and has not moved for this long is the key
// at rest (a resting finger or drift): it ends there
#define LP_STILL_US 1000000u
#define LP_STILL_BAND 2
// Misclicks are counted over this many presses
#define LP_WINDOW 20
#define LP_WINDOW_MISCLICKS 2
// Clean presses in a row before a key is loosened one step
#define LP_LOOSEN_AFTER 8
// Presses between steps back towards the defaults
#define LP_DECAY_EVERY 64
// A press held longer than this was meant
#define LP_HOLD_US 150000u
#define LP_LEARNED_DEFAULT                                                     \
  {.speed = LP_SPEED_DEFAULT, .firm = LP_FIRM_DEFAULT, .rest = 0}

// Kept in RAM only (counts start again at power-up)
typedef struct {
  bool in_stroke;
  bool fired;
  bool fired_intent;
  bool was_pressed;
  uint8_t peak;
  uint8_t clean_run;
  uint8_t decay_run;
  uint8_t still_ref;   // travel the stroke has stayed around since still_us
  uint32_t still_us;
  bool holding;        // still down at least as deep as where it fired
  uint8_t fire_raw;    // travel where it fired
  uint32_t fire_us;    // when the stroke's first press fired
  uint32_t held_us;    // how long it stayed down that deep
  uint32_t miss_speed; // last LP_WINDOW presses, bit set = speed misclick
  uint32_t miss_firm;  // the same for firm point misclicks
  int32_t fire_speed;  // speed when it fired, units/ms x16
  int32_t max_speed;   // fastest downward speed in the stroke, x16
  uint16_t depth_x16;  // usual depth of clean presses x16 (0 = not known yet)
  uint8_t depth_n;
  uint16_t presses;    // presses since power-up
  uint16_t misclicks;  // of those, caught as misclicks
} lp_key_t;

// Where a fast press fires: 0.10 mm, or just past the key's rest movement
uint8_t lp_point(const lp_learned_t *l);
// The key settings Lowest point mode plays with. `user` gives the let-go
// distance, the dead zones (the top one is the larger of the user's and the
// learned rest) and the Key Print flag; `actuation` is the key's own
// actuation point (the firm point never goes past it). Writes the firm point.
void lp_effective(const soul_key_t *user, const lp_learned_t *l,
                  uint8_t actuation, soul_key_t *out, uint8_t *firm);
void lp_reset_key(lp_key_t *k, lp_learned_t *l);
// Bring learned values into the current bounds; true if any changed
bool lp_clamp(lp_learned_t *l);
// Once per scan per key, after Intent Trigger has run. `raw` is the travel
// before dead zones, `actuation` the key's own actuation point (the firm
// point is not raised past it, where it would do nothing). Returns true when
// the learned values changed.
bool lp_feed(lp_key_t *k, lp_learned_t *l, uint8_t raw, uint8_t actuation,
             const intent_state_t *st, uint32_t now_us);
