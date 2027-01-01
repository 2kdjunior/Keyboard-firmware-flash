/*
 * Rapid Trigger + (soul_rtp.h) on the PC: a finger that taps one key, the
 * reading of a floor that gives, and the usual rules as one line (pressed
 * until the stem has risen 0.1 mm). Built by tools/test_all.py with
 * core/soul_core.c and core/soul_rtp.c.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "soul_rtp.h"

static int failed, checked;
#define CHECK(what, ok)                                                        \
  do {                                                                         \
    checked++;                                                                 \
    if (!(ok)) {                                                               \
      failed++;                                                                \
      printf("FAIL line %d: %s\n", __LINE__, what);                            \
    }                                                                          \
  } while (0)

// The key: rest, seat (the stem on the floor, the spring's force only),
// counts; the usual rules let go RT counts above the seat (0.1 mm there)
#define REST 2000.0
#define SEAT 2700.0
#define RT 36.0

static uint32_t now_us = 5000000u;
static uint32_t seed = 12345u;
// A whole tap reads this many counts off (a seat moves a little from one
// press to the next)
static double seat_off;
// -1..1
static double noise(void) {
  seed = seed * 1664525u + 1013904223u;
  return (double)(seed >> 8) / (double)(1u << 23) - 1.0;
}

// Quick taps: held for so long that the push goes as the held level is first
// there (10 ms to settle and two blocks of 16 levels after landing)
#define QUICK_FROM 29.5
#define QUICK_TO 46.0

typedef struct {
  double squash;     // counts a hold pushes the reading past the seat
  double drain_ms;   // the push goes away over this long, the stem still down
  uint32_t read_us;  // one reading of the key to its next
  double sd;         // noise, counts
  uint8_t live;
  bool veto;
  bool dip;          // the push dips to nothing and comes straight back, once
  double hold_ms;    // held this long before the let-go (0: 130 ms)
  double shift;      // 60 ms into the hold the reading falls by this many
                     // counts for 100 ms, with no change of the push (a
                     // neighbouring key, the finger rolling on the cap)
  double lift_ms;    // the stem takes this long to come up 4 mm (0: 10 ms),
                     // from rest: slowly at first
  bool stay;         // the shift stays to the end of the tap
} finger_t;

typedef struct {
  double usual_ms; // the usual rules' let-go, from the start of the drain
  double plus_ms;  // what is reported
  int back;        // times the key went down again while the usual rules held it
  double up_ms;    // how long it was up before that
  bool later;      // reported pressed while the usual rules had it up
} tap_t;

// The reading `ms` into a tap. *drain: when the last drain starts
static double reading(const finger_t *f, double ms, double *drain) {
  const double hold = f->hold_ms > 0 ? f->hold_ms : 130.0;
  const double dip = f->dip ? f->drain_ms + 5.0 + 120.0 : 0.0;
  const double shift =
      f->shift != 0 && ms >= 70.0 && (ms < 170.0 || f->stay) ? f->shift : 0.0;
  const double stay = f->stay ? shift : 0.0;
  *drain = 10.0 + hold + dip;
  if (ms < 8.0)
    return REST + (SEAT - REST) * ms / 8.0;
  if (ms < 10.0)
    return SEAT + f->squash * (ms - 8.0) / 2.0;
  if (f->dip && ms >= 10.0 + hold && ms < *drain) {
    const double t = ms - 10.0 - hold;
    if (t < f->drain_ms)
      return SEAT + f->squash * (1.0 - t / f->drain_ms);
    if (t < f->drain_ms + 5.0)
      return SEAT + f->squash * (t - f->drain_ms) / 5.0;
    return SEAT + f->squash;
  }
  if (ms < *drain)
    return SEAT + f->squash - shift;
  const double t = ms - *drain;
  if (t < f->drain_ms)
    return SEAT + f->squash * (1.0 - t / f->drain_ms) - stay;
  // (4 mm in 10 ms; or from rest, as a stem does that a finger lets up)
  const double u = (t - f->drain_ms) / (f->lift_ms > 0 ? f->lift_ms : 10.0);
  const double r = SEAT - (SEAT - REST) * (f->lift_ms > 0 ? u * u : u) - stay;
  return r < REST ? REST : r;
}

static tap_t tap(rtp_slot_t *s, const finger_t *f) {
  tap_t r = {.usual_ms = -1.0, .plus_ms = -1.0};
  const uint32_t t0 = now_us;
  bool usual = false, was = false, done = false;
  double out_at = 0.0, drain = 0.0, deepest = 0.0;
  for (;;) {
    const double ms = (double)(now_us - t0) / 1000.0;
    const double x = reading(f, ms, &drain) + f->sd * noise() + seat_off;
    if (ms > drain + f->drain_ms + 10.0 + 60.0)
      break;
    // The usual rules: the travel stops at the floor, and a key that has
    // come up RT from its deepest is let go
    const double travel = x > SEAT ? SEAT : x;
    if (travel > deepest)
      deepest = travel;
    if (!usual && !done && x >= REST + 150.0)
      usual = true;
    else if (usual && travel <= deepest - RT)
      usual = false, done = true;
    const bool p = rtp_step(s, (uint16_t)(x + 0.5), usual, x >= SEAT - 45.0,
                            f->live, f->veto, now_us);
    if (p && !usual)
      r.later = true;
    if (was && !p) {
      out_at = ms;
      r.plus_ms = ms - drain;
    }
    if (!was && p && usual && ms > 20.0) {
      r.back++;
      r.up_ms = ms - out_at;
    }
    if (done && r.usual_ms < 0.0)
      r.usual_ms = ms - drain;
    was = p;
    now_us += f->read_us;
  }
  return r;
}

// 0..1
static double uni(void) { return (noise() + 1.0) / 2.0; }

// Taps until rule 2 is on (0: not within `most`)
static int learn(rtp_slot_t *s, const finger_t *f, int most) {
  for (int n = 1; n <= most; n++) {
    const tap_t t = tap(s, f);
    CHECK("learning: never reported pressed after the usual let-go", !t.later);
    CHECK("learning: never later than the usual rules",
          t.plus_ms <= t.usual_ms + 1e-9);
    if (s->flags & RTP_ON)
      return n;
  }
  return 0;
}

int main(void) {
  const uint8_t both = RTP_LIVE_FLOOR | RTP_LIVE_PRESSURE;
  rtp_slot_t *s;

  // --- slots ---
  for (uint32_t k = 0; k < SOUL_RTP_SLOTS; k++)
    CHECK("a slot for each of the first keys", rtp_take(10 + k) != NULL);
  CHECK("no slot for one more", rtp_take(99) == NULL);
  CHECK("a key keeps its slot", rtp_take(12) == rtp_slot(12));
  rtp_slot(12)->key1 = 0;
  CHECK("a slot given back is gone", rtp_slot(12) == NULL);
  s = rtp_take(99);
  CHECK("and goes to the next key", s && s == rtp_slot(99) && s->key1 == 100);
  CHECK("a new key starts fresh",
        s->seat == 0 && s->score == 0 && s->step == RTP_STEP_FIRST &&
            s->noise == RTP_NOISE_FIRST && s->bits == 0);
  CHECK("key 0 has no slot by mistake", rtp_slot(0) == NULL);
  CHECK("key 255 cannot take a slot", rtp_take(255) == NULL && rtp_slot(255) == NULL);
  memset(rtp_slots, 0, sizeof(rtp_slots));
  CHECK("key 254 can take a slot", rtp_take(254) != NULL && rtp_slot(254) != NULL);
  memset(rtp_slots, 0, sizeof(rtp_slots));

  // --- a floor that gives, a key read every 150 us ---
  const finger_t soft = {.squash = 16, .drain_ms = 15, .read_us = 150,
                         .sd = 1.0, .live = both};
  s = rtp_take(1);
  int n = learn(s, &soft, 40);
  printf("soft floor, read every 150 us: the pressure part is on after %d taps\n", n);
  CHECK("rule 2 switches itself on within 20 taps", n > 0 && n <= 20);
  CHECK("rule 1 has its seats", s->seats >= RTP_SEATS_MIN && s->spread <= RTP_SPREAD_MAX);
  CHECK("the seat is where the stem rests",
        s->seat > (SEAT - 6) * 16 && s->seat < (SEAT + 6) * 16);
  CHECK("the squash is what the hold adds", s->squash >= 11 && s->squash <= 21);
  double lead = 0, least = 1e9;
  for (int i = 0; i < 20; i++) {
    const tap_t t = tap(s, &soft);
    CHECK("on: never reported pressed after the usual let-go", !t.later);
    CHECK("on: nothing taken back", t.back == 0);
    lead += (t.usual_ms - t.plus_ms) / 20;
    if (t.usual_ms - t.plus_ms < least)
      least = t.usual_ms - t.plus_ms;
    CHECK("on: let go during the drain", t.plus_ms > 0 && t.plus_ms < soft.drain_ms);
  }
  printf("  let-go sooner than the usual rules: mean %.2f ms, least %.2f ms\n", lead, least);
  CHECK("on: several ms sooner", lead >= 4.0 && least >= 2.0);
  CHECK("on: no wrong one counted", s->wrongs == 0);

  // The push dips and comes straight back: let go, taken back, counted
  finger_t dip = soft;
  dip.dip = true;
  const uint8_t score = s->score, step = s->step;
  tap_t t = tap(s, &dip);
  printf("  a dip: up for %.1f ms, score %u to %u, step %u to %u\n", t.up_ms,
         score, s->score, step, s->step);
  CHECK("a dip: the key goes down again by itself, once", t.back == 1);
  CHECK("a dip: within the check time", t.up_ms > 0 && t.up_ms <= RTP_CHECK_MAX_MS + 2);
  // (the real let-go that ends this tap is seen early again: one back)
  CHECK("a dip: counted",
        s->wrongs == 1 && s->score <= score - RTP_WRONG + 1 && s->step == step + 1);
  CHECK("a dip: never later all the same", !t.later && t.plus_ms <= t.usual_ms);

  // Locked: nothing adapts, the key still works
  finger_t locked = dip;
  locked.live = both | RTP_LIVE_LOCKED;
  const uint8_t score2 = s->score, step2 = s->step, flags2 = s->flags;
  t = tap(s, &locked);
  CHECK("locked: a dip is still taken back and counted", t.back == 1 && s->wrongs == 2);
  CHECK("locked: score, step and on/off stay",
        s->score == score2 && s->step == step2 && s->flags == flags2);
  locked.dip = false;
  for (int i = 0; i < 5; i++)
    tap(s, &locked);
  CHECK("locked: clean taps change nothing either", s->score == score2 && s->step == step2);

  // No pressure let-go when it may not: the option, a knock on the desk
  finger_t floor_only = soft;
  floor_only.live = RTP_LIVE_FLOOR;
  t = tap(s, &floor_only);
  CHECK("off the floor only: no let-go during the drain", t.plus_ms >= soft.drain_ms);
  CHECK("off the floor only: never later", !t.later && t.plus_ms <= t.usual_ms);
  finger_t knock = soft;
  knock.veto = true;
  t = tap(s, &knock);
  CHECK("a knock: no let-go during the drain", t.plus_ms >= soft.drain_ms && !t.later);

  // Forget
  s->trim = 1;
  rtp_forget(s);
  CHECK("forget: what was learned is gone, the key and its trim stay",
        s->seat == 0 && s->score == 0 && s->flags == 0 && s->seats == 0 &&
            s->wrongs == 0 && s->step == RTP_STEP_FIRST && s->key1 == 2 && s->trim == 1);
  s->trim = 0;
  t = tap(s, &soft);
  CHECK("forgotten: as a new key, never later", !t.later && t.plus_ms <= t.usual_ms && t.back == 0);

  // --- a stiff floor: it gives 2 counts. Too little to take a share of, so
  // rule 2 goes by the smallest change the noise allows (the patient mean) ---
  finger_t stiff = soft;
  stiff.squash = 2;
  stiff.lift_ms = 30;
  s = rtp_take(2);
  n = learn(s, &stiff, 40);
  printf("stiff floor (2 counts): the pressure part is on after %d taps\n", n);
  CHECK("stiff floor: rule 2 switches itself on all the same",
        n > 0 && n <= 40);
  lead = 0, least = 1e9;
  for (int i = 0; i < 20; i++) {
    t = tap(s, &stiff);
    CHECK("stiff floor: never later, nothing taken back",
          !t.later && t.plus_ms <= t.usual_ms + 1e-9 && t.back == 0);
    lead += (t.usual_ms - t.plus_ms) / 20;
    if (t.usual_ms - t.plus_ms < least)
      least = t.usual_ms - t.plus_ms;
  }
  printf("  let-go sooner than the usual rules: mean %.2f ms, least %.2f ms\n",
         lead, least);
  CHECK("stiff floor: sooner on average", lead >= 2.0 && least >= 0.0);
  CHECK("stiff floor: said so", rtp_stiff(s));
  CHECK("stiff floor: no wrong one counted", s->wrongs == 0);
  // Held for 20 s: the noise alone never lets it go
  finger_t held = stiff;
  held.hold_ms = 20000;
  t = tap(s, &held);
  CHECK("stiff floor: a long hold is never let go",
        t.back == 0 && s->wrongs == 0 && !t.later);
  // The reading falls by 4 counts with no change of the push, and stays:
  // let go, taken back within the check time, counted
  finger_t shifted = stiff;
  shifted.shift = 4;
  shifted.hold_ms = 300;
  const uint8_t score3 = s->score, step3 = s->step;
  t = tap(s, &shifted);
  printf(
      "  a shift of 4 counts: up for %.1f ms, score %u to %u, step %u to %u\n",
      t.up_ms, score3, s->score, step3, s->step);
  CHECK("stiff floor, a shift: the key goes down again by itself",
        t.back >= 1 && s->wrongs >= 1);
  CHECK("stiff floor, a shift: within the check time",
        t.up_ms > 0 && t.up_ms <= RTP_CHECK_MAX_MS + 2);
  CHECK("stiff floor, a shift: counted", s->score < score3 && s->step > step3);
  CHECK("stiff floor, a shift: never later all the same",
        !t.later && t.plus_ms <= t.usual_ms + 1e-9);
  // ... and a key that keeps being shifted learns that its reading sways:
  // the shifts are no let-go any more (or rule 2 is off)
  int backs = 0;
  for (int i = 0; i < 8; i++) {
    t = tap(s, &shifted);
    backs += t.back;
    CHECK("stiff floor, shift after shift: never later", !t.later);
  }
  t = tap(s, &shifted);
  printf("  8 more shifts: %d let go and were taken back; then sway %u/64, rule 2 %s\n",
         backs, s->sway, s->flags & RTP_ON ? "on" : "off");
  CHECK("stiff floor, shift after shift: it stops letting go",
        backs <= 3 && (t.back == 0 || !(s->flags & RTP_ON)));
  // In calm holds the sway comes down again and the key gains as before
  for (int i = 0; i < 40; i++)
    tap(s, &stiff);
  lead = 0;
  for (int i = 0; i < 10; i++) {
    t = tap(s, &stiff);
    lead += (t.usual_ms - t.plus_ms) / 10;
  }
  printf("  after 40 calm taps: sway %u/64, rule 2 %s, %.2f ms sooner\n", s->sway,
         s->flags & RTP_ON ? "on" : "off", lead);
  CHECK("stiff floor: back to work after the shifts", (s->flags & RTP_ON) && lead >= 2.0);

  // --- a floor that gives nothing, and a stem that comes up from rest ---
  finger_t rigid = soft;
  rigid.squash = 0;
  rigid.lift_ms = 30;
  s = rtp_take(5);
  n = learn(s, &rigid, 60);
  printf("rigid floor (0 counts): the pressure part is %s",
         n ? "on" : "not on after 60 taps\n");
  if (n)
    printf(" after %d taps\n", n);
  lead = 0;
  for (int i = 0; i < 20; i++) {
    t = tap(s, &rigid);
    CHECK("rigid floor: never later, nothing taken back",
          !t.later && t.plus_ms <= t.usual_ms + 1e-9 && t.back == 0);
    lead += (t.usual_ms - t.plus_ms) / 20;
  }
  printf("  let-go sooner than the usual rules: mean %.2f ms\n", lead);
  CHECK("rigid floor: no wrong one counted", s->wrongs == 0);
  held = rigid;
  held.hold_ms = 20000;
  t = tap(s, &held);
  CHECK("rigid floor: a long hold is never let go",
        t.back == 0 && s->wrongs == 0 && !t.later);

  // --- a key read once every 1.2 ms (no live reading) ---
  finger_t slow = soft;
  slow.read_us = 1200;
  s = rtp_take(3);
  n = learn(s, &slow, 60);
  printf("soft floor, read every 1200 us: the pressure part is on after %d taps\n", n);
  CHECK("slow reads: rule 2 still switches itself on", n > 0 && n <= 40);
  lead = 0;
  for (int i = 0; i < 20; i++) {
    t = tap(s, &slow);
    CHECK("slow reads: never later", !t.later && t.plus_ms <= t.usual_ms + 1e-9);
    lead += (t.usual_ms - t.plus_ms) / 20;
  }
  printf("  let-go sooner than the usual rules: mean %.2f ms\n", lead);
  CHECK("slow reads: sooner on average", lead >= 2.0);

  // --- locked from the start: it never switches on ---
  finger_t never = soft;
  never.live = both | RTP_LIVE_LOCKED;
  s = rtp_take(4);
  for (int i = 0; i < 30; i++)
    tap(s, &never);
  CHECK("locked from the start: rule 2 stays off", s->score == 0 && !(s->flags & RTP_ON));
  CHECK("locked from the start: the seat is still measured", s->seats >= RTP_SEATS_MIN);

  // --- a quick tap: the push goes just as the hold's held level is there ---
  // (a held level that was read one level late lost these let-gos)
  s = rtp_take(6);
  n = learn(s, &soft, 40);
  int quick = 0, quick_n = 0;
  for (double h = QUICK_FROM; h <= QUICK_TO; h += 0.5) {
    finger_t f = soft;
    f.hold_ms = h;
    t = tap(s, &f);
    CHECK("a quick tap: never later", !t.later && t.plus_ms <= t.usual_ms + 1e-9);
    quick_n++;
    if (t.usual_ms - t.plus_ms >= 0.5)
      quick++;
  }
  printf("quick taps (held %g to %g ms): %d of %d let go sooner than the usual rules\n",
         QUICK_FROM, QUICK_TO, quick, quick_n);
  CHECK("quick taps: the pressure part is there from the first held level",
        n > 0 && quick == quick_n);

  // --- a let-go taken back, and the real one right after it ---
  // (the stem never left the floor: the off-the-floor part must still be
  // there while the hold settles again)
  s = rtp_take(7);
  n = learn(s, &stiff, 40);
  double plain = 0;
  for (int i = 0; i < 8; i++) {
    t = tap(s, &stiff);
    plain += (t.usual_ms - t.plus_ms) / 8;
  }
  int soon = 0, soon_n = 0;
  for (double h = 55.0; h <= 67.0; h += 1.0) {
    finger_t f = stiff;
    f.shift = 6;
    f.stay = true;
    f.hold_ms = h;
    const uint8_t w = s->wrongs;
    t = tap(s, &f);
    CHECK("taken back, then let go: never later",
          !t.later && t.plus_ms <= t.usual_ms + 1e-9);
    if (s->wrongs > w) {
      soon_n++;
      if (t.usual_ms - t.plus_ms >= 1.0)
        soon++;
      printf("  taken back, the stem lifts %.0f ms after the shift: %.2f ms sooner than "
             "the usual rules\n", h - 45.0, t.usual_ms - t.plus_ms);
    }
    // (calm taps between them: the key's sway comes down again)
    for (int i = 0; i < 12; i++)
      tap(s, &stiff);
  }
  printf("  %d of %d such let-gos still came before the usual rules' (a tap with "
         "nothing taken back: %.2f ms)\n", soon, soon_n, plain);
  CHECK("taken back, then let go: the off-the-floor part is still there",
        n > 0 && soon_n >= 1 && soon == soon_n);

  // --- a floor that gives a lot, and taps of every kind ---
  // (a seat that moves by a count from tap to tap, pushes of different
  // strength, holds from 30 ms, a push that goes in 2 to 27 ms. Some of these
  // holds are not known well, so their call is made the stiff floor's way and
  // comes early in the let-go. With the stiff floor's short check such a call
  // was taken back while the push was still going (4 of these taps): the
  // short check is only for a key whose seats lie close. One is left, where
  // the push takes 27 ms to go and the long check is over first)
  int deep_back = 0, deep_n = 0;
  for (int k = 0; k < 24; k++) {
    static const double sds[] = {0.5, 1.0, 1.5, 2.0};
    static const uint32_t reads[] = {125, 150, 300, 500, 1200};
    memset(rtp_slots, 0, sizeof(rtp_slots));
    s = rtp_take(1);
    for (int i = 0; i < 300; i++) {
      seat_off = noise();
      const finger_t f = {.squash = 40.0 * (0.8 + 0.4 * uni()),
                          .drain_ms = 2.0 + 25.0 * uni(),
                          .sd = sds[k % 4],
                          .hold_ms = 30.0 + 250.0 * uni() * uni(),
                          .lift_ms = 6.0 + 20.0 * uni(),
                          .read_us = reads[k % 5],
                          .live = both};
      t = tap(s, &f);
      CHECK("a floor that gives a lot: never later",
            !t.later && t.plus_ms <= t.usual_ms + 1e-9);
      if (i >= 60) {
        deep_back += t.back;
        deep_n++;
      }
    }
  }
  seat_off = 0;
  printf("a floor that gives 40 counts, taps of every kind: %d of %d taken back\n",
         deep_back, deep_n);
  CHECK("a floor that gives a lot: a let-go is hardly ever taken back",
        deep_back <= 1);

  printf("%d of %d checks passed\n", checked - failed, checked);
  return failed ? 1 : 0;
}
