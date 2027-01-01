/*
 * Rapid Trigger + : a held key lets go when the finger starts to ease off,
 * before the key has moved.
 *
 * A key held at the bottom carries more finger force than the spring needs
 * (about 0.55 N at the bottom of a Hall-effect switch, against a hold of 1 to
 * 2.5 N). To let go, the finger first has to take that extra push away, and
 * that takes roughly 5 to 30 ms. Until it has, the stem sits still on the
 * floor of the switch and Rapid Trigger, which waits for the key to rise,
 * sees nothing.
 *
 * The sensor can see it. The floor under a key gives a little (the switch's
 * pad or damper, foam, the plate), and the sensor is at its sharpest at the
 * bottom of the travel (the travel is the logarithm of the reading). So the
 * reading of a bottomed key moves with the push on it. The travel itself is
 * clipped at the bottom, so this works on the reading, in counts.
 *
 * What a key learns, by itself, from its own let-gos:
 *   seat    the reading where the stem rests on the floor with no extra push
 *           (the last quiet reading before each fast let-go)
 *   squash  how far a hold pushes the reading past the seat
 *   noise   how much its reading wanders at the bottom, which sets how small
 *           a change it may trust (so a quiet key on a stiff floor still
 *           works, and a noisy one asks for more)
 *
 * Two rules, both only ever ADD an earlier let-go to a key that the usual
 * rules (Rapid Trigger, Intent Trigger, the hold guard) have pressed:
 *   1. Off the floor: the key is clearly above its seat and rising fast. No
 *      wait for the hold guard's 0.25 mm. Works on any keyboard.
 *   2. Pressure: most of the squash has gone within a few tens of
 *      milliseconds while the stem still sits on the floor. Needs a floor
 *      that gives. If the push comes back, or the stem is still on the floor
 *      after the check time, the key goes down again and gets stricter.
 * Rule 2 starts in shadow: it only counts the let-gos it would have seen
 * early (+1) and the wrong calls (-RTP_WRONG), and switches itself on at
 * RTP_SCORE_ON, off again at RTP_SCORE_OFF.
 *
 * The usual rules keep running underneath on their own state, so a let-go is
 * never later than without this. One key, its own sensor: nothing here looks
 * at another key, and nothing is sent that the finger is not doing.
 *
 * Memory: one rtp_slot_t (56 bytes) per key that has it on, SOUL_RTP_SLOTS
 * keys at once (a board with little RAM lowers it in its config.h).
 */
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// 0 leaves it out of a build
#if !defined(SOUL_RTP)
#define SOUL_RTP 1
#endif

// 4.1: the pressure part on a floor that gives too little for a share of the
// squash as well ("stiff", below). A firmware file with no room for it leaves
// it out (keyboard.json _soul.defines SOUL_RTP_STIFF 0): such a key then has
// the off-the-floor part only, as in 4.0, and the program is told so
#if !defined(SOUL_RTP_STIFF)
#define SOUL_RTP_STIFF 1
#endif
// Keys that can have it at once
#if !defined(SOUL_RTP_SLOTS)
#define SOUL_RTP_SLOTS 8
#endif

// Time inside: 256 us ticks, 16 bits (only spans of a few hundred ms)
#define RTP_TICK_SHIFT 8
// One level: the mean of the readings of 4 ticks (1.024 ms)
#define RTP_BIN 4u
// The held level: the oldest of RTP_RING blocks of RTP_BLOCK_MS levels (16 to
// 64 ms old), from the second block on
#define RTP_RING 4u
#define RTP_BLOCK_MS 16u
#define RTP_HELD_FIRST 2u
// On the floor and quiet this many levels in a row: the landing is over
#define RTP_SETTLE_MS 10u

// Levels are counts x16. The sizes below are for a key whose level wanders by
// one count from one to the next (noise 16); a key's own noise scales them,
// between half (noise 8) and double (noise 32)
#define RTP_NOISE_FIRST 16
#define RTP_NOISE_MIN 8
#define RTP_NOISE_MAX 32
// Rising at least this fast, counts per level: the stem is on its way up
#define RTP_FAST 4
// Quieter than this: sitting still
#define RTP_SLOW 2
// This far above the seat: off the floor
#define RTP_OFF 12
// A floor that gives at least this is read by the share of the squash that
// has gone (RTP_STEPS below)
#define RTP_SQUASH_MIN 6
// A floor that gives less ("stiff") is read by the smallest change the key
// itself shows to be no accident. What is watched there is the patient mean:
// how far the last few levels (about 4 ms) lie under the held level. `sway`
// is how far that mean wanders in a hold, of itself: the quick noise, what
// drifts slowly, a restless finger, all of it, as this key has it. A let-go
// is this many sways (x 1/8, and an eighth more a step: 6.25 and 13.75 at the
// first step) under the held level: in the patient mean, or in one level
// with three quarters of it in the level before
#define RTP_STIFF_MEAN 5
#define RTP_STIFF_FAST 11
// The sway is taken as at least this (1/64 of a count; the let-go sizes are
// 1.5 and 3.2 counts then): a neighbouring key's magnet moves a reading by
// about half a count, whatever the noise. And what a key starts with
#define RTP_SWAY_MIN 15
#define RTP_SWAY_FIRST 64
// A key that has learned a squash under this (counts) has a stiff floor
// however quiet it is: there one hold that reads enough for the share still
// lets go on no less than RTP_STIFF_MEAN sways
#define RTP_STIFF_SURE 4
// After a pressure let-go: the push is back when the reading has come back by
// this share of the squash (sixteenths), at least RTP_BACK_MIN
#define RTP_BACK 6
#define RTP_BACK_MIN 3

// How much of the squash must be gone (sixteenths), by step. A wrong call
// moves the key one step up, RTP_CLEAN clean ones one step back
#define RTP_STEPS 6
#define RTP_STEP_FIRST 2
#define RTP_CLEAN 200

#define RTP_SCORE_MAX 24
#define RTP_SCORE_ON 12
#define RTP_SCORE_OFF 4
#define RTP_WRONG 4
// A pressure let-go only counts as seen early when it led by this (ticks)
#define RTP_LEAD_MIN 8u
// ... and one made the stiff floor's way by this: there is less to lead by
// there, above all where a held key is read all the time
#define RTP_LEAD_STIFF 4u
// Rule 1 needs this many seats, all within RTP_SPREAD_MAX (half counts)
#define RTP_SEATS_MIN 4
#define RTP_SPREAD_MAX 12
// After this many let-gos a floor that still reads too stiff is called stiff
#define RTP_SEATS_STIFF 16
// The check time after a pressure let-go: twice what it usually leads by
// and 8 ms, within these (ms). On a stiff floor the call comes as the stem is
// about to leave: twice the lead and 4 ms, from RTP_CHECK_STIFF_MS. (Only
// where the seats lie within RTP_SPREAD_MAX: a call made the stiff floor's
// way because the seat is not known has the long check)
#define RTP_CHECK_MIN_MS 16u
#define RTP_CHECK_MAX_MS 40u
#define RTP_CHECK_STIFF_MS 6u

// `live` for rtp_step
enum {
  RTP_LIVE_FLOOR = 1u << 0,    // rule 1 may let go
  RTP_LIVE_PRESSURE = 1u << 1, // rule 2 may let go (once the key has proven it)
  // Learning is locked: a key's score, its step and whether rule 2 is on stay
  // as they are (its seat, squash and noise are measurements: they still follow)
  RTP_LIVE_LOCKED = 1u << 2,
};

// rtp_slot_t.flags
enum {
  RTP_ON = 1u << 0, // rule 2 has proven itself on this key
};

enum {
  RTP_IDLE = 0, // not on the floor
  RTP_LAND,     // on the floor, settling
  RTP_HOLD,     // held on the floor
  RTP_FIRED,    // rule 2 has called a let-go; being checked
  RTP_OFF_FLOOR // left the floor
};

// rtp_slot_t.bits
enum {
  RTP_B_RUN = 1u << 0,     // the usual rules have the key pressed
  RTP_B_SEEN = 1u << 1,    // `slow` holds a level of this press
  RTP_B_FAST = 1u << 2,    // the last level rose fast
  RTP_B_FIRED = 1u << 3,   // rule 2 called this press's let-go
  RTP_B_OUT = 1u << 4,     // let go by this feature (the key reads up)
  RTP_B_STIFF = 1u << 5,   // rule 2 called it the stiff floor's way
  RTP_B_BACK = 1u << 6,    // a call of this press was taken back: it settles again
};

typedef struct {
  // --- What the key has learned (until forgotten or the power goes) ---
  uint16_t seat;  // level
  uint8_t spread; // how far seats lie apart, half counts
  uint8_t squash; // counts
  uint8_t noise;  // |level - last level| on the floor, sixteenths of a count
  uint8_t lead;   // quarter ms a pressure let-go came before the usual one
  uint8_t score;
  uint8_t step;
  uint8_t seats;
  uint8_t flags;
  uint8_t clean;
  uint8_t odd;
  uint8_t wrongs; // let-gos taken back, in all (stops at 255)
  int8_t trim;    // added to `step` (a learner outside may set it), -2..+2
  uint8_t key1;   // the key + 1; 0 = the slot is free
  // How far the patient mean wanders in a hold on a stiff floor (1/64 of a
  // count, a long and exact mean over 128 levels): what such a floor's
  // let-go is sized by
  uint8_t sway;
  // --- This press (cleared when it ends) ---
  uint8_t state;
  uint8_t bits;
  uint8_t n;  // readings gathered for the level
  uint8_t at; // the newest block in `ring`
  uint32_t sum; // readings gathered for the level
  uint32_t acc; // levels gathered for the block
  uint16_t bin;     // when the level being gathered started
  uint16_t fire;    // when rule 2 called the let-go
  uint16_t fast_at; // when the fast rise started
  uint16_t off_at;  // when the stem left the floor
  uint16_t prev;
  uint16_t held;
  // Held: the patient mean, how far the last levels lie under `held`, x4
  // (signed). After rule 2 fired: the lowest level since
  uint16_t low;
  uint16_t
      slow; // the last quiet level on the floor (a seat, if a let-go follows)
  uint16_t ring[RTP_RING];
  uint8_t have, ms, settle;
  uint8_t sway_lo; // learned: `sway`, the part under one (x256)
} rtp_slot_t;
// The first bytes of a slot, as they are, are what a program is told about a
// key (seat ... bits): this layout is part of the protocol
#define RTP_REPORT 18
_Static_assert(offsetof(rtp_slot_t, bits) + 1 == RTP_REPORT &&
                   offsetof(rtp_slot_t, state) == 16 &&
                   offsetof(rtp_slot_t, key1) == 14 && sizeof(rtp_slot_t) == 56,
               "the layout of a Rapid Trigger + slot is fixed");

extern rtp_slot_t rtp_slots[SOUL_RTP_SLOTS];

// The key's slot, or NULL
rtp_slot_t *rtp_slot(uint32_t key);
// The key's slot; a key that has none takes a free one and starts fresh
// (NULL: SOUL_RTP_SLOTS keys have it already, or the key is 255). A slot is
// given back by setting its key1 to 0.
rtp_slot_t *rtp_take(uint32_t key);
// Forget what a slot's key has learned. (A key that is let go by this feature
// at that moment stays up until the usual rules let it go.)
void rtp_forget(rtp_slot_t *s);

// One reading of a key. `adc`: its reading before the filter, counts, larger
// = deeper. `classic`: the usual rules have it pressed. `at_bottom`: its
// travel says it is near the bottom (used until the seat is known). `veto`:
// rule 2 must not call a let-go now (the board was bumped). Returns whether
// the key is pressed.
bool rtp_step(rtp_slot_t *s, uint16_t adc, bool classic, bool at_bottom,
              uint8_t live, bool veto, uint32_t now_us);

// Worth reading as often as a moving key now: between the pressure part's
// call and what proves it right or wrong (the stem leaves, or the push comes
// back), a few ms. Not for the whole hold: that made every other key's scan
// 8 to 11% slower for as long as a key with the switch was held, and the
// rule does as well on one reading a scan (emulator, 1.2 ms a reading)
static inline bool rtp_wants(const rtp_slot_t *s) {
  return s->state == RTP_FIRED;
}

// The floor gives too little for rule 2 (what a program shows; the rule
// itself just never fires there)
static inline bool rtp_stiff(const rtp_slot_t *s) {
  const int32_t q = s->noise < RTP_NOISE_MIN   ? RTP_NOISE_MIN
                    : s->noise > RTP_NOISE_MAX ? RTP_NOISE_MAX
                                               : s->noise;
  return s->seats >= RTP_SEATS_STIFF &&
         (int32_t)s->squash * 16 < RTP_SQUASH_MIN * q + (int32_t)s->spread * 16;
}
