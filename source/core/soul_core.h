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
// Keys the Key Print records: all of them, unless a chip with little RAM
// (Soul N32G, 32 KB) lowers it; keys past it report no strokes
#if !defined(SOUL_KP_KEYS)
#define SOUL_KP_KEYS SOUL_NUM_KEYS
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
  // Rapid Trigger + (4.0, soul_rtp.h): a held key lets go when the finger
  // eases off, before the key rises (keys with Rapid Trigger on)
  SOUL_KEY_RTP = 1u << 3,
  SOUL_KEY_FLAGS = 0x0F,
  // 4.0, never stored (lp_effective_key sets it on the settings a learning
  // key plays with): the quick lift that lets a key without Rapid Trigger go
  // wants LP_LIFT_SPEED, not the key's press speed. A key that became strict
  // about brushes let go as late as a slow lift (20 ms and more).
  SOUL_KEY_LIFT = 1u << 7,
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

// Samples kept. The speed is taken over a fixed time (SOUL_SPEED_SPAN_US),
// not a fixed number of samples, so a faster scan does not shorten it (a
// shorter window lets sensor noise look like a fast press: 0 false presses
// with 4 samples at 650 us frames, 79 at 325 us frames, latency.md exp7)
//
// A board whose frames are always 0.5 ms or longer can keep 4 (the build
// sets it for every file, keyboard.json _soul.defines): the sample at least
// SOUL_SPEED_SPAN_US old is then always among the last 4, so the speeds are
// the same as with 8, in 20 bytes less per tracker (two per key). The
// Keychron HE boards with 14 or more columns (frames of 1.1-1.9 ms, 64 KB
// of RAM) do.
#if !defined(SOUL_SPEED_WINDOW)
#define SOUL_SPEED_WINDOW 8
#endif
_Static_assert(SOUL_SPEED_WINDOW >= 2 && SOUL_SPEED_WINDOW <= 255,
               "SOUL_SPEED_WINDOW");
// Speed = newest sample minus the newest one at least this old (the oldest
// kept when none is that old yet). 3 frames (1.95 ms) at the board's real
// ~1.55 kHz scan, as in 2.07; 3 samples (1.5 ms) at 2 kHz, also as before;
// 5-6 samples at 3-4 kHz instead of 3
#define SOUL_SPEED_SPAN_US 1500u
// Samples closer together than this are not stored (the last speed is
// returned), so a main loop that runs much faster than the ADC refresh does
// not fill the window with copies of one reading
// (r7: a board whose frames are shorter than 250 us sets it lower in its
// keyboard.json _soul.defines: every second sample would be left out, and
// Intent Trigger's two samples in a row would take four frames)
#if !defined(SOUL_SPEED_MIN_DT_US)
#define SOUL_SPEED_MIN_DT_US 250u
#endif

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
// The speed itself: dd travel units over dt us, in units per ms x16
// (truncated towards 0). For |dd| <= 255 exactly what the 64-bit
// dd * 16000 / dt gives (2.10: a 32-bit divide)
int32_t soul_speed_scale(int32_t dd, uint32_t dt);
// A sample into a full window without working out the speed (the matrix's
// quiet keys, r7): the caller keeps SOUL_SPEED_MIN_DT_US
static inline void soul_speed_store(soul_speed_t *s, uint8_t distance,
                                    uint32_t now_us) {
  const uint32_t h = s->head;
  s->t[h] = now_us;
  s->d[h] = distance;
  s->head = (uint8_t)((h + 1) % SOUL_SPEED_WINDOW);
}
// ... and the speed at the last one stored (also in s->last)
int32_t soul_speed_again(soul_speed_t *s);

//--------------------------------------------------------------------+
// Intent Trigger
//--------------------------------------------------------------------+

typedef enum {
  INTENT_IDLE = 0,
  INTENT_DOWN,
  INTENT_LIFTED,
} intent_phase_t;

// A fast press must be over the speed limit on at least this many samples in
// a row, so one noisy reading can never fire a key
#define INTENT_RUN 2
// ... and for at least this long (time, not readings: 2 samples at 2 kHz or
// at the real ~1.55 kHz scan, 3 at 4 kHz, so a faster scan does not confirm
// sooner). 20 us under 0.5 ms so clock jitter at 2 kHz cannot add a sample.
#define INTENT_CONFIRM_US 480u

//--------------------------------------------------------------------+
// Release-rebound guard (2.10, features-new.md #3; the idea of Wooting's
// "Debounce Filter", openwoot rebound.rs, MIT): a key let go fast hits the
// top of its housing and bounces back down a little (0.1-0.3 mm for 1-3 ms).
// With a very shallow point that bounce is a second press. For
// SOUL_REBOUND_US after a key let go came back up to its lowest point (the
// turnaround) a press needs more than 0.3 mm (SOUL_REBOUND_POINT). A first
// press (the key was not just let go), a Rapid Trigger re-press from deeper
// than 0.3 mm and any point already that deep are never held back.
//--------------------------------------------------------------------+

// 0 leaves it out, and the Rapid Trigger noise guard below (the generic
// Soul AT32 build, whose flash is full: its keyboard.json _soul.defines)
#if !defined(SOUL_REBOUND)
#define SOUL_REBOUND 1
#endif
#define SOUL_REBOUND_US 8000u
// Past 0.3 mm (20 units on a 4 mm switch)
#define SOUL_REBOUND_POINT                                                     \
  ((255 * 300 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM + 1)

// The two fixed depths, in travel units. They are the standard curve's;
// matrix.c moves them to the same readings on a picked switch's curve, or a
// steeper one would put them nearer to the noise
typedef struct {
  uint8_t ultra;   // SOUL_ULTRA_POINT
  uint8_t rebound; // SOUL_REBOUND_POINT
} soul_points_t;
extern soul_points_t soul_points;

typedef struct {
  uint32_t top_us; // when the key reached `low`
  uint8_t low;     // the lowest travel since it came back up
  bool armed;
} soul_rebound_t;

#if SOUL_REBOUND
// A key was let go (any way)
void soul_rebound_arm(soul_rebound_t *r, uint8_t distance, uint32_t now_us);
// Every step of a key that is not pressed: the least travel a press needs
// now (0 = no limit). The time counts from the lowest point (the turnaround).
uint8_t soul_rebound_need(soul_rebound_t *r, uint8_t distance,
                          uint32_t now_us);
#else
static inline void soul_rebound_arm(soul_rebound_t *r, uint8_t distance,
                                    uint32_t now_us) {
  (void)r, (void)distance, (void)now_us;
}
static inline uint8_t soul_rebound_need(soul_rebound_t *r, uint8_t distance,
                                        uint32_t now_us) {
  (void)r, (void)distance, (void)now_us;
  return 0;
}
#endif

typedef struct {
  soul_speed_t speed;
  uint8_t phase;
  uint8_t extremum;
  uint8_t run;  // samples in a row over the speed limit
  uint8_t seen; // last speed sample looked at
  uint32_t run_us; // when the run of samples over the limit started
  bool pressed;
  bool fast;      // moving down fast, not pressed yet (for the bump guard)
  bool by_intent; // the current press fired at the intent point
  // This step the key was moving down fast, not pressed, while `block` held
  // early fires back (neighbour shadow or bump guard)
  bool held_back;
  // After a let-go: the key has sat still under the intent point since
  // still_us (it goes back to idle after INTENT_REARM_US)
  bool still;
  // The current press is a re-press after a lift (Rapid Trigger, or Intent
  // Trigger's own quick lift), not a first press. `by_intent` stays as the
  // stroke's first press set it (it picks the Rapid Trigger reset point), so
  // whether this press fired early is soul_early_fire(). In the padding after
  // `still`: the struct does not grow (88 bytes, RAM on the 64 KB Keychron
  // builds).
  bool repress;
  // How surely this key is pressed (matrix.c matrix_trust, 4.0), in the padding
  // after `repress`: strokes that went on down less touches that turned back,
  // and what this stroke was so far (TRUST_WENT, TRUST_TOUCHED)
  uint8_t trust;
  uint8_t trust_now;
  uint32_t still_us;
  // When the current press started (a press from INTENT_DOWN; the hold
  // guard counts from it)
  uint32_t down_us;
  // Rapid Trigger noise guard (2.10): the caller sets `adc` (the key's
  // filtered reading, ADC counts, larger = deeper) and `rt_guard` before each
  // step; a Rapid Trigger let-go or re-press then also needs the reading to
  // have moved at least rt_guard counts from `ext_adc` (the deepest reading of
  // the press, the highest since the let-go). 0 = no guard.
  uint16_t adc;
  uint16_t ext_adc;
  uint8_t rt_guard;
  // Echo Guard (2.11), in the padding after rt_guard so the struct
  // does not grow (RAM on the 64 KB Keychron builds): the caller sets the least travel a first press needs
  // this step (0 = none, soul_echo_need). Only the first press of a stroke
  // waits for it; let-go and Rapid Trigger re-presses never do.
  uint8_t echo_min;
  // This step the key would have pressed but Echo Guard held it back
  bool echo_held;
  // The caller knows it is going down over the speed limit (a key that is
  // always read, matrix_track.h; it then sets confirm_us to UINT32_MAX)
  bool sure;
  // Release-rebound guard (2.10)
  soul_rebound_t rebound;
} intent_state_t;

// After a let-go the key is ready for a fresh press (idle) once it is back
// under the intent point and has sat still there this long, so a little drift
// at rest cannot leave it half pressed
#define INTENT_REARM_US 100000u
// "Still": slower than this, units/ms x16 (1 unit/ms)
#define INTENT_STILL_SPEED 16

//--------------------------------------------------------------------+
// Hold guard (2.09): a key held down does not let go on a small wobble
//--------------------------------------------------------------------+

// A press this long is a hold
#if !defined(SOUL_HOLD_US)
#define SOUL_HOLD_US 150000u
#endif
// While held, finger pressure at the bottom of the travel is not a lift:
// the deepest point counts as at most this far above the bottom (0.15 mm)
#define SOUL_HOLD_BOTTOM ((255 * 150 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)
// While held, a let-go must be quick (the spring pushing the key up, at
// least 6 units/ms, units/ms x16), or (Rapid Trigger) a clear rise of at
// least this much (0.25 mm): a finger that slowly floats up a little keeps
// the key down
#define SOUL_HOLD_LIFT ((255 * 250 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)
#define SOUL_LETGO_SPEED (6 * 16)

// Whether a pressed key lets go. `need`: the rise from `extremum` (the
// deepest point of the press) that lets go; `min_speed`: the upward speed it
// also needs (units/ms x16), 0 = none (Rapid Trigger); `held`: the press has
// lasted SOUL_HOLD_US.
bool soul_letgo(uint8_t extremum, uint8_t distance, uint32_t need,
                int32_t speed, int32_t min_speed, bool held);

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
// The same with the confirmation time given (intent_step_rt uses
// INTENT_CONFIRM_US; Lowest point mode's strictest steps wait longer)
bool intent_step_cfm(intent_state_t *st, const soul_key_t *k, uint8_t actuation,
                     uint8_t rt_down, uint8_t rt_up, bool continuous,
                     uint8_t distance, uint8_t raw, uint32_t now_us,
                     bool block, uint32_t confirm_us);

// Whether the current press fired early, at the intent point: a first press
// that Intent Trigger fired fast. A re-press after a lift (Rapid Trigger) is
// never an early fire, whatever the stroke's first press was.
// Key Print, the Proof Recorder and the misclick key count only these.
static inline bool soul_early_fire(const intent_state_t *st) {
  return st->by_intent && !st->repress;
}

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

// Once per scan: begin, note every Intent Trigger key after its step (not a
// key the neighbour shadow held back: that one is moving because a
// neighbour is pressed, not because the board was knocked), end
void soul_bump_begin(soul_bump_t *b, uint32_t now_us);
void soul_bump_note(soul_bump_t *b, const intent_state_t *st);
void soul_bump_end(soul_bump_t *b, uint32_t now_us);

//--------------------------------------------------------------------+
// Neighbour shadow (2.08): a key may not fire early (Intent Trigger, Ultra
// Click, Lowest point) while a neighbouring key is much deeper and much
// faster than it. That is a finger pulled along by the one next to it, or
// the side of a keycap: the pressed key is the real press. The shadowed key
// still fires at its firm point. It costs nothing while no neighbour moves;
// the shadow lifts as soon as the neighbour stops (bottomed out or held), so
// a held W never holds D back. In the misclick simulation it stopped every
// sympathetic fire (452 of 4,000 -> 0) for +0.14 ms on average in real
// two-key chords (misclicks.md 3.3).
//
// Neighbours: keys whose caps touch in a row or overlap the row above or
// below, at most SOUL_NB_MAX each (nearest first), always both ways.
//--------------------------------------------------------------------+

#define SOUL_NB_MAX 8
#define SOUL_NB_NONE 255
// N shadows K when N is at least this many times as fast as K (K counted at
// least SOUL_SHADOW_FLOOR) and at least this many times as deep plus the
// margin (noise at rest)
#define SOUL_SHADOW_RATIO 3
#define SOUL_SHADOW_FLOOR 16 // units/ms x16 = 1 unit/ms
#define SOUL_SHADOW_MARGIN 4

typedef uint8_t soul_nb_t[SOUL_NB_MAX];
// Echo Guard's wider table: keys in the row above or below whose centres
// are at most this far apart sideways (quarter keys: 1.25 keys), so W's
// finger neighbours A and D are both in it (D only touches W's corner)
#define SOUL_ECHO_REACH 5

// Build the table from key positions in quarter keys: x (left edge), width
// and row of each key. A key with width 0 has no position (no neighbours).
// Returns the number of keys that got at least one neighbour.
uint32_t soul_nb_build(soul_nb_t *nb, uint32_t n, const uint8_t *x4,
                       const uint8_t *w4, const uint8_t *row,
                       uint32_t stride);
// The same with `reach` for the rows above and below (0 = the rule above)
uint32_t soul_nb_build_reach(soul_nb_t *nb, uint32_t n, const uint8_t *x4,
                             const uint8_t *w4, const uint8_t *row,
                             uint32_t stride, uint32_t reach);

// The rule on its own: does a neighbour at travel dn / speed vn shadow a key
// at travel dk / speed vk (raw travel, speed in units/ms x16)?
bool soul_shadow_rule(uint8_t dk, int32_t vk, uint8_t dn, int32_t vn);

typedef struct {
  uint8_t d[SOUL_NUM_KEYS];   // raw travel at the last scan
  int16_t v[SOUL_NUM_KEYS];   // speed at the last scan, units/ms x16
  uint8_t on[(SOUL_NUM_KEYS + 7) / 8]; // shadowed this scan
  uint32_t t_prev, t_now;     // the last two scans (for keys with no speed)
  uint32_t held_back;         // early fires held back since power-up
} soul_shadow_t;

// Never between these two keys (a SOCD pair, the movement keys...): may be
// NULL
typedef bool (*soul_shadow_exempt_t)(uint8_t a, uint8_t b);

// Start of a scan: work out which keys are shadowed from the last scan's
// travel and speed. With nb NULL nothing is shadowed.
void soul_shadow_begin(soul_shadow_t *sh, const soul_nb_t *nb, uint32_t n,
                       soul_shadow_exempt_t exempt, uint32_t now_us);
static inline bool soul_shadowed(const soul_shadow_t *sh, uint32_t key) {
  return key < SOUL_NUM_KEYS && ((uint32_t)sh->on[key / 8] >> (key % 8) & 1u);
}
// After a key's step: its raw travel and speed (units/ms x16), or
// SOUL_SPEED_UNKNOWN for a key without a speed tracker (taken from the
// change since the last scan)
#define SOUL_SPEED_UNKNOWN INT32_MIN
void soul_shadow_note(soul_shadow_t *sh, uint32_t key, uint8_t raw,
                      int32_t speed);

//--------------------------------------------------------------------+
// Echo Guard (2.11): a finger pulled along by the one next to it.
//
// Fingers are not independent: when one finger strikes a key, the fingers
// next to it move with it ("finger enslaving", Zatsiorsky, Li and Latash
// 2000; Häger-Ross and Schieber 2000), a little later and much weaker. On a
// keyboard where every key fires a fraction of a millimetre down, that echo
// is enough to press the key under the neighbouring finger: W pressed hard
// by the middle finger drags the ring finger on A down with it. The
// neighbour shadow (2.08) only stops that while the neighbour is still much
// faster, only for early fires and never between the movement keys, which
// is where it happens most in a game.
//
// Echo Guard is the part electronic drums call crosstalk cancel, done with
// a finger's timing: for SOUL_ECHO_US after a key next to it started a
// strike, a key that is shallower than that neighbour and at most half as
// fast as the neighbour's strike was needs a deeper press before it fires
// (its echo depth, about 1.0 mm). A real press on it is fast (fires early,
// untouched) or goes on down (fires at the echo depth); an echo stops short.
// The neighbour's own press is never touched, nor any let-go or Rapid
// Trigger re-press, nor a key that was already down. It never sends
// anything: it can only make one of the player's own keys wait.
//
// Never between the two keys of a SOCD / Key Print pair (A and D, W and S):
// a counter-strafe is pressed on purpose. Between W and A or W and D it does
// act, because that is the pair of fingers it is for; a diagonal pressed on
// purpose is fast or deep and passes.
//
// It learns on the keyboard only when told, never by itself: the misclick
// key makes a key's echo depth a step higher when that key misfired with a
// neighbour's strike still fresh, the missed-it key a step lower when Echo
// Guard held that key back. (Learning from "held back, then pressed again
// soon" made every movement key looser in the benchmark: a real press of A
// often follows an echo on A.) RAM only: back to the default at power-up.
//--------------------------------------------------------------------+

#if !defined(SOUL_ECHO)
#define SOUL_ECHO 1
#endif
// How long after a neighbour's strike starts its echo is watched for
#if !defined(SOUL_ECHO_US)
#define SOUL_ECHO_US 80000u
#endif
// A strike: at least this fast (units/ms x16, 3 units/ms) and this deep
#define SOUL_ECHO_STRIKE_SPEED (3 * 16)
#define SOUL_ECHO_STRIKE_D 8
// The echo depth: the default and its bounds (1.0, 0.6 and 1.5 mm)
#if !defined(SOUL_ECHO_DEPTH)
#define SOUL_ECHO_DEPTH ((255 * 1000 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)
#endif
#define SOUL_ECHO_DEPTH_MIN ((255 * 600 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)
#define SOUL_ECHO_DEPTH_MAX ((255 * 1500 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)
// One step of learning (0.125 mm)
#define SOUL_ECHO_STEP 8
// A stroke held back and pressed again within this long (counted only)
#define SOUL_ECHO_RETRY_US 250000u
// The missed-it key looks back this far for a stroke Echo Guard held back
#define SOUL_ECHO_MISSED_US 2000000u
// A neighbour that stopped moving down this long ago no longer drags
// anything: a finger's echo lags it by up to about 25 ms, so what still goes
// down 30 ms after the neighbour stopped is a press of its own (0 = only the
// window counts). The benchmark's best trade (core/bench/README.md).
#if !defined(SOUL_ECHO_LAG_US)
#define SOUL_ECHO_LAG_US 30000u
#endif
// The key must be at most 1/SOUL_ECHO_WEAK as fast as the neighbour's strike
#define SOUL_ECHO_WEAK 2
// Once held back, the whole stroke waits for the echo depth (1) or only
// while the neighbour's strike is fresh (0)
#if !defined(SOUL_ECHO_STICKY)
#define SOUL_ECHO_STICKY 0
#endif
// The early fire (Intent Trigger) waits for it too (1), or only the firm
// point does (0)
#if !defined(SOUL_ECHO_EARLY)
#define SOUL_ECHO_EARLY 1
#endif

// Times are kept in 1.024 ms ticks (now_us >> 10) in 16 bits: 4 bytes a key
// less than microseconds. They wrap after 67 s, so every one is only
// believed while its bit (fresh, retry) says it is recent, and the bits are
// cleared every scan once too old.
typedef struct {
  uint16_t strike_ms[SOUL_NUM_KEYS]; // when the key's last strike started
  uint16_t held_ms[SOUL_NUM_KEYS];   // when a stroke held back last ended
  uint16_t fast_ms[SOUL_NUM_KEYS];   // when it last moved down fast
  int16_t peak[SOUL_NUM_KEYS];       // fastest speed of that strike, x16
  uint8_t depth[SOUL_NUM_KEYS];      // echo depth (0 = SOUL_ECHO_DEPTH)
  uint8_t striking[(SOUL_NUM_KEYS + 7) / 8]; // strike started, still down
  uint8_t fresh[(SOUL_NUM_KEYS + 7) / 8];    // strike younger than ECHO_US
  uint8_t held[(SOUL_NUM_KEYS + 7) / 8];     // this stroke was held back
  uint8_t retry[(SOUL_NUM_KEYS + 7) / 8];    // held_us is set
  uint8_t echoed[(SOUL_NUM_KEYS + 7) / 8];   // it fired with an echo fresh
  uint32_t caught; // strokes held back since power-up
  uint32_t passed; // presses that went on past the echo depth
  uint16_t retries; // held back, then pressed again at once (looser)
} soul_echo_t;

#define SOUL_ECHO_BIT(a, k) (((uint32_t)(a)[(k) / 8] >> ((k) % 8)) & 1u)

// The key's echo depth now
static inline uint8_t soul_echo_depth(const soul_echo_t *e, uint32_t key) {
  return key < SOUL_NUM_KEYS && e->depth[key] ? e->depth[key]
                                              : (uint8_t)SOUL_ECHO_DEPTH;
}
void soul_echo_reset(soul_echo_t *e);
// After a key's step (with soul_shadow_note): its raw travel and speed
// (units/ms x16, as the shadow keeps it)
void soul_echo_note(soul_echo_t *e, uint32_t key, uint8_t raw, int32_t speed,
                    uint32_t now_us);
// Before key's step: the least travel its first press needs now (0 = none).
// Uses the shadow's travel and speed of the last scan. `firm`: the key's own
// firm point (the echo depth is never under it). `pressed`: the key is down
// already (then 0).
uint8_t soul_echo_need(soul_echo_t *e, const soul_shadow_t *sh,
                       const soul_nb_t *nb, uint32_t n,
                       soul_shadow_exempt_t exempt, uint32_t key, uint8_t firm,
                       bool pressed, uint32_t now_us);
// After key's step: whether it fired (a first press this step), whether Echo
// Guard was watching it (`active`: soul_echo_need gave more than 0), whether
// it held it back (intent_state_t.echo_held), and its raw travel. Counts, and
// what the misclick / missed-it keys need.
void soul_echo_after(soul_echo_t *e, uint32_t key, bool fired, bool active,
                     bool held, uint8_t raw, uint32_t now_us);
// The misclick key on a key that just fired (stricter if it fired with an
// echo fresh) / the missed-it key on a key that did not fire (looser if Echo
// Guard held it back). Returns whether the depth changed.
bool soul_echo_misclick(soul_echo_t *e, uint32_t key);
bool soul_echo_missed(soul_echo_t *e, uint32_t key);

//--------------------------------------------------------------------+
// Proof Recorder (2.11): a stricter trial rule judged beside the live one on
// every press. It never changes what the keyboard sends; the event log marks
// each fire the trial would have refused, and the misclick key labels the
// bad ones, so a change can be proven on the player's own hands first.
// The trial is "no early fire shallower than `floor_`" (a depth floor):
// it accepts a press once the key, still pressed, is at the floor or deeper
// while still moving fast (Intent's run), or reached the firm point, or fired
// at the firm point anyway. A merely later fire is not a refusal.
#define SOUL_TRIAL_FLOOR 26 // units, about 0.41 mm
static inline bool soul_trial_ok(const intent_state_t *st, uint8_t distance,
                                 uint8_t firm, uint8_t floor_) {
  if (!st->pressed)
    return false;
  if (!soul_early_fire(st) || !floor_)
    return true; // fired at the firm point, a re-press (or no trial)
  if (firm && distance >= firm)
    return true;
  return distance >= floor_ && st->run >= INTENT_RUN;
}
// The trial's own floor point for a key (Lowest point mode's early point
// raised to the floor, never past the firm point; 0 = leave it)
static inline uint8_t soul_floor_point(uint8_t point, uint8_t firm,
                                       uint8_t floor_) {
  if (!floor_ || point >= floor_)
    return point;
  return firm && firm < floor_ ? firm : floor_;
}

// Per-key sensor noise (2.08). Idle = not pressed, under
// SOUL_NOISE_IDLE_MAX and no stroke (deeper than that, or pressed) for
// SOUL_NOISE_SETTLE_US before and after: the spread of the key's raw sensor
// reading then.
// Also the deepest travel of a movement that went back to rest without
// pressing the key (brushes, resting fingers, noise). O(1) per scan. The
// idle measurement covers the first 65,535 idle readings after a reset
// (about 42 s at the real scan rate); the deepest travel keeps going.
//--------------------------------------------------------------------+

#define SOUL_NOISE_IDLE_MAX 20      // about 0.3 mm
#define SOUL_NOISE_REST 2           // back at rest: a movement is over
#define SOUL_NOISE_SETTLE_US 50000u // after a stroke or press

typedef struct {
  uint16_t ref;   // first idle reading (sums are kept around it)
  uint16_t lo, hi;
  uint16_t n;
  int32_t sum;
  uint32_t sum_sq;
  // Idle readings of the last SOUL_NOISE_SETTLE_US, counted only once that
  // time has passed with no stroke (the start of a slow press is not noise)
  uint16_t p_lo, p_hi, p_n, p_ms;
  int32_t p_sum;
  uint32_t p_sum_sq;
  uint16_t busy_ms; // (now_us >> 10) when it last was not idle
  uint8_t deep;     // deepest unpressed movement
  uint8_t cur;      // deepest travel of the movement going on now
  bool pressed_now; // the movement going on now pressed the key
  bool p_open;      // the pending readings have started (p_ms is set)
} soul_noise_t;

void soul_noise_reset(soul_noise_t *z);
void soul_noise_feed(soul_noise_t *z, uint16_t adc, uint8_t raw, bool pressed,
                     uint32_t now_us);
// The same, with the idle readings taken only when `sample` is set (2.10:
// the firmware samples on about one scan in SOUL_NOISE_EVERY, at random
// scans). Strokes, the deepest unpressed movement and the times the pending
// readings start and go in are followed on every call, exactly as with every
// reading sampled: only the number of idle readings changes.
void soul_noise_feed_ex(soul_noise_t *z, uint16_t adc, uint8_t raw,
                        bool pressed, uint32_t now_us, bool sample);
// Idle peak-to-peak (ADC counts, capped at 255) and standard deviation x10
// (capped at 255); both 0 before any idle reading
uint8_t soul_noise_p2p(const soul_noise_t *z);
uint8_t soul_noise_sd10(const soul_noise_t *z);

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
  // Where the reading sits at rest: 0, or above it when the sensor reads a
  // little pressed at rest (a rest the matrix has not got right yet). The gate
  // and the wobble are measured from here. It follows the travel down at once,
  // and up only when a movement that ends no lower settles (KP_REST_STILL_US).
  uint8_t rest_level;
  // Lowest travel since the stroke last went deeper, and when the stroke last
  // went deeper or lower than that (it has settled when that is a while ago)
  uint8_t trough;
  uint32_t moved_us;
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
  // The last change of direction alone (counter-strafe practice): ms
  // from letting go of the old key to pressing the new one, negative when
  // both were held that long. Sits in what was padding: no RAM added.
  int16_t last_ms;
  uint32_t sum_overlap_ms;
  uint32_t sum_gap_ms;
  uint8_t pending; // key pressed while its partner was still down, 255 = none
  uint8_t last_to; // the key that change went to, 255 = none yet
  uint8_t gap_from; // last release into neutral, consumed by the next press
} kp_pair_t;

_Static_assert(sizeof(kp_pair_t) == 20, "kp_pair_t keeps its size (no RAM)");

typedef struct {
  bool running;
  uint32_t started_us;
  // Time recorded, kept by kp_tick so it does not wrap with the 32-bit
  // microsecond clock (71.6 min)
  uint32_t clock_us; // last tick
  uint32_t elapsed_ms;
  uint32_t elapsed_rem_us;
  kp_key_t keys[SOUL_KP_KEYS];
  kp_pair_t pairs[SOUL_NUM_PAIRS];
  // Logical press state and times, for the pair overlap
  uint32_t press_us[SOUL_KP_KEYS];
  uint32_t release_us[SOUL_KP_KEYS];
  bool down[SOUL_KP_KEYS];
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
// kp_suggest never asks for a stricter Intent Trigger speed or a longer
// Rapid Trigger let-go than a key has out of the box (SOUL_KEY_DEFAULT's 6
// units/ms, keyboard.json's 11 = 0.17 mm): both only made counter-strafes
// slower (round 5 "Fingers or settings?" bench). Only a key that misfired
// (KP_SUGGEST_INTENT_STRICTER) asks for a faster press than that. The speed
// stays at KP_IT_SPEED_MIN or more for a slow presser (before round 5: 2).
#define KP_IT_SPEED_MAX 6
#define KP_IT_SPEED_MIN 4
#define KP_RT_UP_MAX 11
// The top dead zone stays at least this far under the intent point
#define KP_TOP_GAP 4

// Rest wobble is learned only under this travel (about 0.3 mm) and only
// after the key has stayed under it this long
#define KP_WOBBLE_MAX 20
#define KP_WOBBLE_US 50000u
// Rest movement (sensor noise, a resting finger): a movement that never
// fires and stays under KP_REST_MOVE_MAX (about 0.6 mm), and at most
// 2 x KP_REST_MARGIN past the wobble learned so far, moves the wobble towards
// it, KP_WOBBLE_STEP at a time: noise, which comes again and again, is
// soon learned; a one-off brush barely moves it. When it went at most
// KP_REST_MARGIN past the wobble it had, it is no stroke.
#define KP_REST_MARGIN 10
// Nor is one no deeper than this (about 0.25 mm), however small the wobble
// learned so far: the first ripples of a noisy sensor
#define KP_REST_FLOOR 16
#define KP_REST_MOVE_MAX 40
#define KP_WOBBLE_STEP 2
// A movement that is not held down and has gone neither deeper nor lower for
// this long has settled: its lowest point is the new rest level (a sensor
// whose rest reading sits above the gate would otherwise hold one endless
// stroke, and every press after it would vanish into it). A press that fired
// counts as a stroke all the same.
#define KP_REST_STILL_US 250000u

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
// its own while you play, so there is nothing to set per key.
//
// 4.0: it records every stroke of every key, as Key Print does while it is
// recording, and sets all of a key's values from that by itself: how fast a
// press must be, where a slow press fires (the firm point), how fine Rapid
// Trigger is and the top dead zone. Every value TENDS LOWER: a run of
// LP_LOWER_AFTER clean presses takes each one step lower (sooner, finer),
// for as long as nothing the key did says no. What says no:
//   - a misclick: a press that fires at the lowest point, stays shallow
//     (under 0.6 mm and well above how deep you usually press) and was only
//     just fast enough (its fastest moment under twice the limit); a slow
//     press that fires at the firm point and goes barely past it; a key that
//     lets go and presses again within LP_FLUTTER_US (Rapid Trigger too fine
//     for how the finger bounces). A fast press held LP_HOLD_US (40 ms) or
//     longer is never a misclick (a slow one: LP_HOLD_FIRM_US, 150 ms, and
//     only while the firm point is not under its start: under it a slow,
//     shallow hold cannot be told from a resting finger). Two misclicks of
//     a kind within LP_WINDOW presses take that kind one step back up, and
//     so does a single one in the LP_PROBE presses after a step lower. Each
//     time that happens the key gets more careful with that kind: the run it
//     needs for the next step lower is four times as long (up to 64 times),
//     and a step lower that held makes it shorter again.
//   - what the key did that was NO press (lp_more_t.ev): the fastest movement
//     that did not fire, the deepest one, and how far a pressed key rises and
//     comes back in its first moments. No step lower goes past these: the
//     speed limit stays over the fastest brush, the firm point LP_SINK_GAP
//     over the deepest sink, the let-go distance 1 to LP_RT_GAP over the finger's
//     bounce. 4.0: the firm point and the let-go distance in use stay that
//     far from them too, before anything fired; they are kept on the
//     keyboard, and fade slowly (LP_FADE_*), so a key tries again later.
// 4.0: the let-go distance is learned without Rapid Trigger as well (the
// Intent lift), and a key outside Lowest point mode can learn its actuation
// point and its Rapid Trigger distances the same way (lp_plain,
// lp_feed_plain).
// A dropped press (see LP_MISS_DEPTH) loosens the speed at once, and small
// slow movements at rest set the top dead zone, as before.
//
// (Until 3.3 a key was held near its start: one step looser at most, and
// drifting back; the firm point stayed between 0.4 and 0.8 mm; Rapid Trigger
// was never touched.)
//
// The speed byte is a step on a ladder: at the strict end a longer
// confirmation stops far more brushes than a higher speed for the same delay
// (limit 10 for 1.5 ms: 0.4 % of synthetic brushes fire; limit 12 for
// 0.5 ms: 13.6 %, misclicks.md 3.1).
// Home keys (W A S D, Shift, Ctrl, Space: fingers rest there) start on the
// default step; reach keys (everything else, hit by moving a finger over)
// start LP_REACH_STEPS stricter.
// The learned values are kept on the keyboard. A twitch that moves exactly
// like a real press cannot be told apart from one.
//--------------------------------------------------------------------+

// What is learned per key and kept on the keyboard (3 bytes)
typedef struct __attribute__((packed)) {
  uint8_t speed; // step on the speed ladder (lp_speed_limit / lp_confirm_us)
  uint8_t firm;  // firm point for a slow press
  uint8_t rest;  // largest movement at rest = top dead zone
} lp_learned_t;

_Static_assert(sizeof(lp_learned_t) == 3, "lp_learned_t is 3 bytes on the wire");

// 4.0: what else is learned per key and kept on the keyboard (6 bytes; in a
// block of its own behind the settings, which keep their layout)
typedef struct __attribute__((packed)) {
  // The let-go distance: travel units added to the key's own Rapid Trigger
  // press and let-go distances, or to its Intent Trigger lift where Rapid
  // Trigger is off (negative: finer)
  int8_t rt;
  // How deep a clean press of this key usually goes (0 = not known yet)
  uint8_t depth;
  // How careful each kind has become: two bits per LP_K_* (0 = a step lower
  // after LP_LOWER_AFTER clean presses, each more: four times as many)
  uint8_t back;
  // What the key did that was no press, per LP_K_*: the fastest movement
  // that did not fire (units/ms), the deepest (travel), and the most a
  // pressed key rose and came back (travel). No value goes lower than these
  // allow; they fade slowly (LP_FADE_*).
  uint8_t ev[3];
} lp_more_t;

_Static_assert(sizeof(lp_more_t) == 6, "lp_more_t is 6 bytes on the wire");
// (lp_key_t.once) the key's presses are not early ones: lp_feed_plain
#define LP_ONCE_PLAIN 0x80
// (lp_key_t.once) the profile is locked: the counts go on, but nothing the
// key learned changes, nor what it is on the way to (lp_lock)
#define LP_ONCE_LOCKED 0x40

// The speed ladder (2.08): step -> speed limit (units/ms) and confirmation
//   step   0    1    2    3    4    5     6     7     8
//   limit  4    5    6    7    8    8     10    10    12
//   ms     0.5  0.5  0.5  0.5  0.5  1.0   1.0   1.5   1.5
// Values saved by older firmware outside these bounds are clamped into them
// the first time the key is played (and saved again)
#define LP_SPEED_STEPS 9
#define LP_SPEED_DEFAULT 2
#define LP_SPEED_MIN 0
#define LP_SPEED_MAX (LP_SPEED_STEPS - 1)
// One step past the ladder (2.10): "firm only". A key that still misclicks
// at the strictest step no longer fires early at all: only its firm point
// fires it. It steps back to LP_SPEED_MAX like any other step lower (a run
// of clean presses, or a dropped press). Firmware older than 2.10 reads it
// as LP_SPEED_MAX.
#define LP_FIRM_ONLY (LP_SPEED_MAX + 1)
// Live learning trim (2.10, per profile): this many steps at most added to
// (+, stricter) or taken from (-, looser) every key's learned step
#define LP_TRIM_MAX 4
// Reach keys start this many steps stricter (limit 8)
#define LP_REACH_STEPS 2
// About 0.6 mm (where it starts), 0.2 mm (least; until 3.3: 0.4 mm) and
// 0.8 mm (most) on a 4 mm switch
#define LP_FIRM_DEFAULT ((255 * 600 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)
#define LP_FIRM_MIN ((255 * 200 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)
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
// At or over the value a key started with, it takes two misclicks of a kind
// within this many presses to take the kind a step back up (under it, one)
#define LP_WINDOW 20
#define LP_WINDOW_MISCLICKS 2
// The three kinds of value that tend lower (lp_key_t.run, .probe, .quiet,
// lp_more_t.ev and two bits each of lp_more_t.back)
enum {
  LP_K_SPEED = 0, // the step on the speed ladder
  LP_K_FIRM,      // the firm point (a plain key: its actuation point)
  LP_K_RT,        // the let-go distance (Rapid Trigger's, or the Intent lift)
  LP_KINDS,
};
// Clean presses in a row before a kind goes one step lower (times 4 for
// each time the kind had to step back up, at most LP_BACK_MAX times: 32,
// 128, 512, 2048 presses)
#define LP_LOWER_AFTER 32
// A kind that misclicks took over where the key starts comes back a step
// after this many clean presses (as up to 3.3), whatever it is under its
// start
#define LP_QUIET 256u
#define LP_BACK_MAX 3
// A step lower is on trial for as long as it took to earn (this many
// presses, counted like the run): one misclick of that kind takes the step
// back, and a step that held makes the kind less careful again
#define LP_PROBE LP_LOWER_AFTER
// What a key did that was no press fades by one unit every this many presses
// (powers of two; the rest movement, as before, every LP_DECAY_EVERY). The
// deepest sink fades slowest: a resting finger that fires the key is the
// worst misclick, and comes back after an hour as easily as after a minute.
#define LP_FADE_SPEED 512
#define LP_FADE_FIRM 4096
#define LP_FADE_RT 512
#define LP_DECAY_EVERY 64
// (a stroke faster than every limit on the ladder is remembered as this)
#define LP_EV_SPEED_MAX 13
// The firm point stays this far under the deepest movement that was no press
// (about 0.13 mm): the point in use is never closer, and after a sink that
// fired the learned point goes there in one go
#define LP_SINK_GAP 8
// Rapid Trigger: the distances the key plays with are its own (the profile's)
// plus what it learned, never finer than LP_RT_MIN (about 0.05 mm) and never
// made wider than LP_RT_MAX (about 0.45 mm) by the learning. They stay
// over how far the pressed key rises and comes back: by a third of that
// rise, 1 to LP_RT_GAP.
// (the quick lift's speed: the lowest limit on the ladder)
#define LP_LIFT_SPEED 4
#define LP_RT_MIN 3
#define LP_RT_MAX 29
// ... and never more than this much finer than the key's own (lp_more_t.rt is
// an int8_t; a key set to 0.6 mm still reaches LP_RT_MIN)
#define LP_RT_LOW (-120)
// The usual depth of a press is kept again when it has moved this far
#define LP_DEPTH_BAND 12
#define LP_RT_GAP 3
// A step back up is at least this much wider, and goes LP_RT_GAP past the
// bounce that let the key go in one go (a step lower: one unit finer)
#define LP_RT_UP 2
// Let go and pressed again (or pressed again and let go) within this time:
// not a finger's doing, Rapid Trigger was too fine
#define LP_FLUTTER_US 15000u
#define LP_FL_SEEN 1u
#define LP_FL_FAR 2u
#define LP_FL_SLOW 4u
// A fast press held this long was meant (a brush has almost no hold, a
// quick tap you meant does)
#define LP_HOLD_US 40000u
// A slow (firm point) press held this long was meant: a resting finger that
// sinks slowly past the firm point and back lingers there much longer than
// a brush, so it keeps 2.07's time
#define LP_HOLD_FIRM_US 150000u
// A dropped press: a stroke that never fired, although it went at least
// LP_MISS_DEPTH deep (about 0.35 mm), stayed there LP_MISS_HOLD_US, and was
// at some moment over the speed limit (and was never held back by the
// neighbour shadow or the bump guard). A brush does not stay that deep that
// long. It loosens the speed LP_MISS_STEPS steps: a quick shallow tap you
// meant must not be lost because brushes tightened the key (misclicks.md
// 3.2; in the 2.08 simulation it cut such dropped taps from 755 to 41 of
// 1,009)
#define LP_MISS_DEPTH 22
#define LP_MISS_HOLD_US 15000u
#define LP_MISS_STEPS 2
#define LP_LEARNED_DEFAULT                                                     \
  {.speed = LP_SPEED_DEFAULT, .firm = LP_FIRM_DEFAULT, .rest = 0}

// Speed limit (units/ms) and confirmation time of a step (clamped)
uint8_t lp_speed_limit(const lp_learned_t *l);
uint32_t lp_confirm_us(const lp_learned_t *l);
// The step a 2.07 speed limit (4-12) becomes: the one with the same limit
// (9 -> 5, 11 -> 7)
uint8_t lp_step_from_limit(uint8_t limit);

// Kept in RAM (counts start again at power-up), but for `more`, which the
// firmware loads and saves beside lp_learned_t
typedef struct {
  bool in_stroke;
  bool fired;
  bool fired_intent;
  bool was_pressed;
  uint8_t peak;
  uint8_t base;        // the step this key starts on (home / reach)
  uint8_t still_ref;   // travel the stroke has stayed around since still_us
  // 2.10: the last stroke ended without firing although it looked meant
  // (held back, or deeper than rest movement): the "missed it" key's pick.
  // Set by lp_feed, cleared by whoever reads it.
  bool near;
  bool holding;        // still down at least as deep as where it fired
  uint8_t fire_raw;    // travel where it fired
  // 4.0: the stroke let go and pressed again at once (LP_FLUTTER_US): bit 0.
  // Bit 1: the press it is in now came after a rise of more than LP_RT_MAX,
  // which no let-go distance the learner may pick would have held. Bit 2:
  // the pressed key's rise has taken longer than a bounce does (LP_FL_*)
  uint8_t flutter;
  // (in the padding) when the pressed key began to rise, ms, the low 8 bits
  uint8_t rise_ms;
  uint32_t still_us;
  uint32_t fire_us;    // when the stroke's first press fired
  uint32_t held_us;    // how long it stayed down that deep
  uint32_t deep_us;    // since when the stroke is LP_MISS_DEPTH deep
  bool deep;           // it is that deep now
  bool deep_held;      // it stayed that deep for LP_MISS_HOLD_US
  bool blocked;        // a fast press was held back in this stroke
  // 4.0: bit per kind, a misclick of that kind is remembered (the next one
  // within LP_WINDOW presses takes the kind a step back up); LP_ONCE_PLAIN,
  // LP_ONCE_LOCKED
  uint8_t once;
  // 4.0, per kind (LP_K_*):
  // clean presses towards the next step lower (every 4th, 16th or 64th
  // press counts for a kind that had to step back up)
  uint8_t run[LP_KINDS];
  // presses left in which one misclick takes the last step lower back
  uint8_t probe[LP_KINDS];
  // presses since the kind's last misclick (255 = that many or more)
  uint8_t quiet[LP_KINDS];
  // 4.0: the pressed key's deepest point so far and how far it has risen
  // from it since (the finger's bounce)
  uint8_t ext;
  uint8_t pend;
  lp_more_t more;      // learned and kept (lp_load)
  // (in the padding) a key outside Lowest point mode: its own actuation
  // point, which it never plays or learns deeper than (0: no such limit)
  uint8_t cap;
  uint16_t tick;       // counts presses (wraps): what fades when
  uint16_t missed;     // strokes taken as dropped presses (since power-up)
  int16_t max_speed;   // fastest downward speed in the stroke, x16
  uint16_t depth_x16;  // usual depth of clean presses x16 (0 = not known yet)
  uint8_t depth_n;
  // (2.10, for the event log) why the last stroke ended (LP_OUT_*, 0 = none
  // since the reader took it) and what that changed in the learned values
  // (LP_CHG_* bits); when the stroke started
  uint8_t outcome;
  uint8_t changed;
  uint16_t presses;    // presses since power-up
  uint16_t misclicks;  // of those, caught as misclicks (or marked)
  uint32_t start_us;
  uint32_t letgo_us;   // 4.0: when the key last let go
} lp_key_t;

// Why a stroke ended (lp_key_t.outcome, 2.10)
enum {
  LP_OUT_NONE = 0,
  LP_OUT_CLEAN,     // fired, a clean press
  LP_OUT_MEANT,     // fired shallow but held a while: meant
  LP_OUT_MISCLICK,  // fired shallow and let go at once: caught as a misclick
  LP_OUT_DROPPED,   // never fired, though fast, deep and held: a dropped press
  LP_OUT_BRUSH,     // never fired, went back up
  LP_OUT_REST,      // never fired, sat still: a resting finger or drift
  LP_OUT_HELD_BACK, // never fired: a fast press was held back (bump guard or
                    // neighbour shadow)
};
// What a stroke changed (lp_key_t.changed)
#define LP_CHG_STRICTER 0x01 // speed step up
#define LP_CHG_LOOSER 0x02   // speed step down
#define LP_CHG_FIRM_DEEPER 0x04
#define LP_CHG_FIRM_SHALLOWER 0x08
#define LP_CHG_REST_UP 0x10
#define LP_CHG_REST_DOWN 0x20
#define LP_CHG_RT_WIDER 0x40 // 4.0
#define LP_CHG_RT_FINER 0x80
// The LP_CHG_* bits between two learned values (not Rapid Trigger's)
uint8_t lp_changes(const lp_learned_t *before, const lp_learned_t *after);

// Where a fast press fires: 0.10 mm, or just past the key's rest movement
uint8_t lp_point(const lp_learned_t *l);
// The key settings Lowest point mode plays with. `user` gives the let-go
// distance of a key without Rapid Trigger, the dead zones (the top one is the
// larger of the user's and the learned rest) and the Key Print flag. `actuation` is the key's own
// actuation point: since 2.10 it no longer caps the firm point (a low
// actuation, as Auto optimise can write, kept the firm point from ever
// tightening). Writes the firm point. A "firm only" key (LP_FIRM_ONLY) gets
// its intent point at the firm point, so nothing fires before it.
// (The confirmation time comes from lp_confirm_us.)
void lp_effective(const soul_key_t *user, const lp_learned_t *l,
                  uint8_t actuation, soul_key_t *out, uint8_t *firm);
// 4.0: the same with what the key itself has seen (`k`, may be NULL): the
// firm point stays LP_SINK_GAP over its deepest movement that was no press,
// and the let-go distance of a key without Rapid Trigger is its own plus
// what the key learned (lp_rt)
void lp_effective_key(const soul_key_t *user, const lp_learned_t *l,
                      const lp_key_t *k, soul_key_t *out, uint8_t *firm);
// 4.0: a key outside Lowest point mode that learns (no early press: a plain
// actuation point). Returns the actuation point it plays with: what it
// learned (lp_learned_t.firm), over its rest movement and over what it has
// seen, and never deeper than the key's own `own`. `out` gets `user` with
// the top dead zone as in Lowest point mode.
uint8_t lp_plain(const soul_key_t *user, const lp_learned_t *l,
                 const lp_key_t *k, uint8_t own, soul_key_t *out);
// Forget everything: a home key (reach false) starts on the default step, a
// reach key LP_REACH_STEPS stricter
void lp_reset_key_as(lp_key_t *k, lp_learned_t *l, bool reach);
// A home key
void lp_reset_key(lp_key_t *k, lp_learned_t *l);
// Bring learned values into the current bounds; true if any changed
bool lp_clamp(lp_learned_t *l);
// Once per scan per key, after Intent Trigger has run. `raw` is the travel
// before dead zones, `rt` the let-go distance the key plays with now (lp_rt
// of its Rapid Trigger let-go distance, or the Intent lift of lp_effective_key
// where Rapid Trigger is off; 0 = nothing is learned about it). Returns true
// when what the key learned changed (the lp_learned_t or k->more).
// (Until 3.3 the fourth argument was the key's own actuation point, which
// nothing used any more.)
bool lp_feed(lp_key_t *k, lp_learned_t *l, uint8_t raw, uint8_t rt,
             const intent_state_t *st, uint32_t now_us);
// 4.0: the same for a key that learns outside Lowest point mode (lp_plain).
// `own` is the key's own actuation point (the point it learned never goes
// deeper, and its next step lower starts from there), `rt` its Rapid Trigger let-go
// distance in use (0 = off), `pressed` what the key's rules decided, `speed`
// its downward speed (x16, soul_speed_t.last), `held_us` how long ago it was
// last pressed.
bool lp_feed_plain(lp_key_t *k, lp_learned_t *l, uint8_t raw, uint8_t own,
                   uint8_t rt, bool pressed, int32_t speed, uint32_t held_us,
                   uint32_t now_us);
// 4.0: a locked profile. Call before lp_feed / lp_feed_plain.
static inline void lp_lock(lp_key_t *k, bool locked) {
  k->once = (uint8_t)(locked ? k->once | LP_ONCE_LOCKED
                             : k->once & (uint8_t)~LP_ONCE_LOCKED);
}
// 4.0: the let-go distance a key plays with: its own (`own`, 0 = off, stays
// off) plus what it learned, LP_RT_MIN or more, and 1 to LP_RT_GAP over the
// bounce it has seen. `k` may be NULL (the key's own).
uint8_t lp_rt(const lp_key_t *k, uint8_t own);
// 4.0: what was kept on the keyboard goes into a key that was just reset
void lp_load(lp_key_t *k, const lp_more_t *m);
// The player says the key's last early fire was a misclick: one speed step
// stricter now (counted as a misclick; past the ladder: firm only). Returns
// true when it changed.
bool lp_mark_misclick(lp_key_t *k, lp_learned_t *l);
// 2.10, the opposite: the key's last stroke should have fired and did not.
// One speed step looser now (at the loosest step: the firm point a step
// shallower), counted as a dropped press. Returns true when it changed.
bool lp_mark_missed(lp_key_t *k, lp_learned_t *l);
// 2.10: the step a key plays with under a profile's trim (-LP_TRIM_MAX..+):
// the learned step plus the trim, inside the ladder. A trim never makes a
// key firm only; a key that learned firm only stays so unless trimmed looser.
uint8_t lp_trim_step(uint8_t speed, int32_t trim);
// 2.10: a key that fires only at its firm point
static inline bool lp_firm_only(const lp_learned_t *l) {
  return l->speed >= LP_FIRM_ONLY;
}

//--------------------------------------------------------------------+
// 2.25: actuation and Rapid Trigger from the keyboard alone (the Fn keys
// SP_ACTUATION_DEEPER .. SP_RAPID_TRIGGER_MORE, fw/src/soul_live.c)
//--------------------------------------------------------------------+

// One press moves every key of the profile one step: the actuation point
// about 0.1 mm, the Rapid Trigger distances about 0.05 mm
#define OB_AP_STEP ((255 * 100 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)
#define OB_RT_STEP                                                             \
  ((255 * 50 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM > 0                        \
       ? (255 * 50 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM                      \
       : 1)
// The program's ranges (the firmware's own actuation clamp is 4-250; the
// Rapid Trigger sliders go to 60)
#define OB_AP_MIN 4
#define OB_AP_MAX 250
#define OB_RT_MIN 1
#define OB_RT_MAX 60
// Presses waiting to be saved, added up, at most this many steps either way
#define OB_STEPS_MAX 42

// One key moved: its actuation point `ap` travel units deeper (negative:
// higher, fires sooner), its Rapid Trigger press and let-go distances `rt`
// units wider (negative: finer, more sensitive). Each stays inside the
// ranges above, and a value already past a range is never pulled the other
// way. Rapid Trigger off (rt_down 0) stays off; rt_up 0 (the same as
// rt_down) stays 0. Returns true when anything changed.
bool ob_move(uint8_t *point, uint8_t *rt_down, uint8_t *rt_up, int32_t ap,
             int32_t rt);
// Steps waiting plus one press (+1 / -1), at most OB_STEPS_MAX either way
int8_t ob_add(int8_t steps, int32_t d);
// What the number row shows: travel `units` in steps of `um` micrometres
// (100: tenths of a mm, 10: hundredths), rounded, at most 99
uint8_t ob_readout(uint8_t units, uint32_t um);
