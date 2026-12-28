/*
 * Soul: the event log (2.10). Why each stroke ended (fired clean, caught as a
 * misclick, held so meant, dropped, a brush, a resting finger, held back by
 * the bump guard or the neighbour shadow, a rebound), and for each early fire
 * a short trace of that key's travel around it. RAM only, read by the
 * program's "What fired and why" (0xB4 EVENTS, 0xB6 SNAPSHOT).
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 */
#include "soul_events.h"

#if defined(SOUL_SETTINGS_OFFSET) && SOUL_EVENTS

#include "hardware/hardware.h"
#include "matrix.h"
#include "soul.h"

#include <string.h>

_Static_assert((SOUL_EVENTS & (SOUL_EVENTS - 1)) == 0 && SOUL_EVENTS <= 32768,
               "SOUL_EVENTS: a power of two up to 32768");
_Static_assert((SOUL_EV_PRE & (SOUL_EV_PRE - 1)) == 0, "SOUL_EV_PRE: a power of two");

static uint8_t ev_ring[SOUL_EVENTS][SOUL_EV_SIZE];
static uint16_t ev_head; // events written (wraps)
static uint16_t ev_tail; // the oldest one still readable (moved by a clear)
static bool ev_lowest;   // Lowest point mode on this scan

// Per key
enum {
  K_IN = 0x01,      // in a stroke (keys outside Lowest point mode)
  K_FAST = 0x02,    // it fired early (Intent Trigger / Ultra Click)
  K_UP = 0x04,      // let go after firing (hold measured)
  K_TRACE = 0x08,   // a trace is being recorded (slot `tslot`)
  K_SHADOW = 0x10,  // the neighbour shadow held it back in this stroke
  K_FIRED = 0x20,   // the last stroke fired (for rebounds)
  K_HELD = 0x40,    // held back in this stroke (bump guard or shadow)
  K_HAS_TRACE = 0x80, // this stroke has a trace (number `tid`)
};
typedef struct {
  uint32_t start_us;
  uint16_t end_t;  // when the last stroke ended (us >> 10)
  uint16_t fire_t; // when it fired (us >> 6)
  uint8_t flags, peak, fire, speed, hold, ttf, tid, tslot;
} ev_key_t;
_Static_assert(SOUL_EV_BUSY_TRACE == K_TRACE, "SOUL_EV_BUSY_TRACE");
static ev_key_t ev_keys[NUM_KEYS];

// The travel of every key over the last SOUL_EV_PRE scans
uint8_t soul_ev_pre[NUM_KEYS][SOUL_EV_PRE];
static uint32_t ev_pre_us[SOUL_EV_PRE];
uint8_t soul_ev_frame;
uint8_t soul_ev_busy[NUM_KEYS];

// Traces (0xB6 sends one per packet, SOUL_EV_TRACE_WIRE bytes)
//   [0] key [1] bit 0 complete, bit 1 Lowest point mode, bit 2 you marked
//   it a misclick (kept over newer ones) [2] number [3] samples up to and
//   with the fire [4] samples [5] Lowest point step (255 = not Lowest point)
//   [6] the deepest other key at the fire (255 = none) [7] its travel
//   [8..9] time between samples, us [10..11] when it fired, ms (low 16
//   bits) [12..] travel, oldest first
#define TR_DONE 0x01
#define TR_LP 0x02
#define TR_MARKED 0x04
#define SOUL_EV_TRACE_N (SOUL_EV_PRE + SOUL_EV_POST)
typedef struct {
  uint8_t key, flags, id, pre, n, step, nb_key, nb_travel;
  uint16_t period_us, fire_ms;
  uint8_t d[SOUL_EV_TRACE_N];
  uint32_t first_us;
} ev_trace_t;
#define SOUL_EV_TRACE_WIRE (12 + SOUL_EV_TRACE_N)
static ev_trace_t ev_traces[SOUL_EV_TRACES];
static uint8_t ev_trace_next, ev_trace_id;

// Proof Recorder (2.11): per key, whether this stroke's press was judged by
// the trial rule and whether the trial accepted it; a misclick mark waiting
// for the key's stroke to end; and the counts since power-up (or 0xB9 reset)
static uint8_t trial_judged[(NUM_KEYS + 7) / 8];
static uint8_t trial_seen[(NUM_KEYS + 7) / 8];
static uint8_t mark_pending[(NUM_KEYS + 7) / 8];
static uint8_t trial_floor = SOUL_TRIAL_FLOOR;
static struct {
  uint32_t fires, refused, marked, marked_refused;
} proof;
#define BIT_ON(b, k) (((b)[(k) / 8] >> ((k) % 8)) & 1u)
#define BIT_SET(b, k) ((b)[(k) / 8] |= (uint8_t)(1u << ((k) % 8)))
#define BIT_CLR(b, k) ((b)[(k) / 8] &= (uint8_t) ~(1u << ((k) % 8)))

void soul_trial_note(uint32_t key, uint8_t distance, uint8_t firm) {
  const intent_state_t *st = &intent_state[key];
  if (!st->pressed)
    return;
  if (st->repress) {
    // A Rapid Trigger re-press is never an early fire, but it is no proof
    // either: the trial would not have fired the first press, so the stroke
    // is accepted only if the re-press goes where the trial would fire (r6:
    // any re-press cleared the refusal of a shallow early fire)
    if (!trial_floor || (firm && distance >= firm) ||
        (distance >= trial_floor && st->run >= INTENT_RUN))
      BIT_SET(trial_seen, key);
    return;
  }
  BIT_SET(trial_judged, key);
  if (soul_trial_ok(st, distance, firm, trial_floor))
    BIT_SET(trial_seen, key);
}

static void proof_count_mark(const uint8_t *ev) {
  proof.marked++;
  if (ev[2] & SOUL_EV_REFUSED)
    proof.marked_refused++;
}

static uint8_t ev_u8(uint32_t v) { return (uint8_t)(v > 255 ? 255 : v); }

static uint8_t ev_speed(int32_t x16) {
  return x16 <= 0 ? 0 : ev_u8((uint32_t)x16 / 16);
}

void soul_ev_scan_begin(uint32_t now_us) {
  soul_ev_frame = (uint8_t)((soul_ev_frame + 1) & (SOUL_EV_PRE - 1));
  ev_pre_us[soul_ev_frame] = now_us;
  ev_lowest = soul_lowest_on();
}

static void ev_trace_start(uint32_t key, ev_key_t *e, uint32_t now_us) {
  // The oldest slot that is not being recorded, and not one you marked if
  // any other is free
  uint32_t slot = SOUL_EV_TRACES;
  for (uint32_t pass = 0; pass < 2 && slot == SOUL_EV_TRACES; pass++)
    for (uint32_t i = 0; i < SOUL_EV_TRACES; i++) {
      const uint32_t s = (ev_trace_next + i) % SOUL_EV_TRACES;
      const ev_trace_t *t = &ev_traces[s];
      if ((t->n && !(t->flags & TR_DONE)) || (!pass && (t->flags & TR_MARKED)))
        continue;
      slot = s;
      break;
    }
  if (slot == SOUL_EV_TRACES)
    return;
  ev_trace_next = (uint8_t)((slot + 1) % SOUL_EV_TRACES);
  ev_trace_t *t = &ev_traces[slot];
  t->key = (uint8_t)key;
  t->flags = ev_lowest ? TR_LP : 0;
  t->id = ++ev_trace_id;
  t->pre = SOUL_EV_PRE;
  t->n = SOUL_EV_PRE;
  t->step = ev_lowest ? soul_lp_learned[key].speed : 255;
  // Oldest first, ending with this scan's travel
  for (uint32_t i = 0; i < SOUL_EV_PRE; i++)
    t->d[i] = soul_ev_pre[key][(soul_ev_frame + 1 + i) & (SOUL_EV_PRE - 1)];
  t->first_us = ev_pre_us[(soul_ev_frame + 1) & (SOUL_EV_PRE - 1)];
  t->period_us = 0;
  t->fire_ms = (uint16_t)timer_read();
  // The deepest other key at that moment (this scan or the last)
  t->nb_key = 255;
  t->nb_travel = 0;
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    if (i != key && soul_shadow.d[i] > t->nb_travel) {
      t->nb_travel = soul_shadow.d[i];
      t->nb_key = (uint8_t)i;
    }
  e->tslot = (uint8_t)slot;
  e->tid = t->id;
  e->flags |= K_TRACE | K_HAS_TRACE;
  (void)now_us;
}

static void ev_trace_add(uint32_t key, ev_key_t *e, uint8_t raw,
                         uint32_t now_us) {
  ev_trace_t *t = &ev_traces[e->tslot];
  if (t->key != key || t->id != e->tid || (t->flags & TR_DONE)) {
    e->flags &= (uint8_t)~K_TRACE; // cleared meanwhile
    return;
  }
  t->d[t->n++] = raw;
  if (t->n >= SOUL_EV_TRACE_N) {
    t->period_us = (uint16_t)M_MIN((now_us - t->first_us) / (t->n - 1u), 0xFFFFu);
    t->flags |= TR_DONE;
    e->flags &= (uint8_t)~K_TRACE;
  }
}

static void ev_push(uint32_t key, ev_key_t *e, uint8_t why, uint8_t chg,
                    uint8_t peak, uint8_t fire, uint8_t speed, uint8_t ttf,
                    uint8_t hold, uint8_t step, bool fast, uint32_t now_us) {
  uint8_t *ev = ev_ring[ev_head & (SOUL_EVENTS - 1)];
  ev_head++;
  if ((uint16_t)(ev_head - ev_tail) > SOUL_EVENTS)
    ev_tail = (uint16_t)(ev_head - SOUL_EVENTS);
  // A rebound: this stroke started right after a stroke of the key that
  // fired ended (the key bouncing back up off the top, or a re-tap)
  const bool rebound = (e->flags & K_FIRED) &&
                       (uint16_t)((uint16_t)(e->start_us >> 10) - e->end_t) <
                           SOUL_EV_REBOUND_MS;
  if (why == LP_OUT_HELD_BACK && (e->flags & K_SHADOW))
    why = SOUL_EV_SHADOWED;
  ev[0] = (uint8_t)key;
  ev[1] = (uint8_t)(why | (ev_lowest ? SOUL_EV_LP : 0) |
                    (fast ? SOUL_EV_FAST : 0) | (rebound ? SOUL_EV_REBOUND : 0));
  ev[2] = (uint8_t)((chg & 0x3F) | (e->flags & K_HAS_TRACE ? SOUL_EV_TRACE : 0));
  if (why != SOUL_EV_MARK) {
    // Proof Recorder: judged and never accepted = the trial refused it
    if (fire) {
      proof.fires++;
      if (BIT_ON(trial_judged, key) && !BIT_ON(trial_seen, key)) {
        ev[2] |= SOUL_EV_REFUSED;
        proof.refused++;
      }
      if (BIT_ON(mark_pending, key)) {
        // Marked while the key was still down
        ev[1] |= SOUL_EV_MARKED;
        proof_count_mark(ev);
      }
    }
    BIT_CLR(trial_judged, key);
    BIT_CLR(trial_seen, key);
    BIT_CLR(mark_pending, key);
  }
  ev[3] = peak;
  ev[4] = fire;
  ev[5] = speed;
  ev[6] = fire ? ttf : 0;
  ev[7] = hold;
  ev[8] = step;
  ev[9] = e->flags & K_HAS_TRACE ? e->tid : 0;
  const uint16_t ms = (uint16_t)timer_read();
  ev[10] = (uint8_t)ms;
  ev[11] = (uint8_t)(ms >> 8);
  e->end_t = (uint16_t)(now_us >> 10);
  e->flags = (uint8_t)((e->flags & K_TRACE) | (fire ? K_FIRED : 0));
}

static void ev_key_on(uint32_t key, uint8_t raw, uint32_t bits,
                      uint32_t now_us);

// A key that moves, is pressed, records a trace or ended a Lowest point
// stroke (soul_ev_key, soul_events.h, takes the rest)
void soul_ev_key_slow(uint32_t key, uint32_t raw, uint32_t bits,
                      uint32_t now_us) {
  ev_key_on(key, (uint8_t)raw, bits, now_us);
  soul_ev_busy[key] = ev_keys[key].flags & (K_IN | K_TRACE);
}

static void ev_key_on(uint32_t key, uint8_t raw, uint32_t bits,
                      uint32_t now_us) {
  const bool pressed = bits & SOUL_EVB_PRESSED,
             was_pressed = bits & SOUL_EVB_WAS_PRESSED,
             intent = bits & SOUL_EVB_INTENT, shadowed = bits & SOUL_EVB_SHADOWED;
  ev_key_t *e = &ev_keys[key];
  if (e->flags & K_TRACE
#if defined(MATRIX_LIVE)
      // (a trace has one time step: the scan's)
      && !matrix_live_pass
#endif
  )
    ev_trace_add(key, e, raw, now_us);
  const intent_state_t *st = &intent_state[key];
  if (intent) {
    if (pressed && !was_pressed && soul_early_fire(st) && !(e->flags & K_TRACE))
      ev_trace_start(key, e, now_us);
    if (shadowed)
      e->flags |= K_SHADOW;
  }

  if (!ev_lowest)
    soul_lp_keys[key].outcome = LP_OUT_NONE; // left from before it was off
  else {
    // Lowest point mode said why the stroke ended (lp_stroke_end)
    e->flags &= (uint8_t)~K_IN; // (a stroke from before it was on)
    lp_key_t *k = &soul_lp_keys[key];
    const uint8_t why = k->outcome;
    if (!why)
      return;
    k->outcome = LP_OUT_NONE;
    if (!k->fired && k->peak < SOUL_EV_MIN_UNFIRED && !k->changed &&
        (why == LP_OUT_BRUSH || why == LP_OUT_REST)) {
      e->flags &= K_TRACE | K_FIRED; // a wobble: not logged
      return;
    }
    e->start_us = k->start_us;
    ev_push(key, e, why, k->changed, k->peak, k->fired ? M_MAX(k->fire_raw, 1) : 0,
            ev_speed(k->max_speed), ev_u8((k->fire_us - k->start_us) / 100),
            ev_u8(k->held_us / 4000), soul_lp_learned[key].speed,
            k->fired && k->fired_intent, now_us);
    return;
  }

  // Every other key: strokes from the travel and the press
  if (!(e->flags & K_IN)) {
    if (raw < SOUL_EV_GATE && !pressed)
      return;
    e->flags = (uint8_t)((e->flags & (K_TRACE | K_HAS_TRACE | K_SHADOW | K_FIRED)) | K_IN);
    e->peak = raw;
    e->fire = e->speed = e->hold = e->ttf = 0;
    e->start_us = now_us;
  }
  if (raw > e->peak)
    e->peak = raw;
  if (intent) {
    const uint8_t v = ev_speed(st->speed.last);
    if (v > e->speed)
      e->speed = v;
    if (st->held_back)
      e->flags |= K_HELD;
  }
  if (pressed && !was_pressed && !e->fire) {
    e->fire = M_MAX(raw, 1);
    e->fire_t = (uint16_t)(now_us >> 6);
    e->ttf = ev_u8((now_us - e->start_us) / 100);
    if (intent && soul_early_fire(st))
      e->flags |= K_FAST;
  }
  if (e->fire && !(e->flags & K_UP)) {
    // Held 1 s or more: 255 now, before the 16-bit time wraps at 4.2 s (r6:
    // a key held 4.5 s was logged as held 0.3 s)
    const uint16_t held = (uint16_t)((uint16_t)(now_us >> 6) - e->fire_t);
    if (!pressed || held >= 255u * 62u) {
      e->flags |= K_UP;
      e->hold = ev_u8(held / 62u);
    }
  }
  if (raw >= SOUL_EV_END || pressed)
    return;
  if (!e->fire && e->peak < SOUL_EV_MIN_UNFIRED && !(e->flags & K_HELD)) {
    e->flags &= (uint8_t)(K_TRACE | K_FIRED);
    return;
  }
  ev_push(key, e,
          e->fire                    ? LP_OUT_CLEAN
          : (e->flags & K_HELD)      ? LP_OUT_HELD_BACK
                                     : LP_OUT_BRUSH,
          0, e->peak, e->fire, e->speed, e->ttf, e->hold, 255,
          (e->flags & K_FAST) != 0, now_us);
}

ROOM_COLD void soul_ev_mark(uint8_t key, uint8_t kind, uint8_t value) {
  if (key >= NUM_KEYS)
    return;
  if (key_matrix[key].is_pressed ||
      (ev_lowest ? soul_lp_keys[key].in_stroke && soul_lp_keys[key].fired
                 : (ev_keys[key].flags & K_IN) && ev_keys[key].fire))
    // Still down, or let go with its stroke not over yet (a finger still
    // resting on the key that misfired: the usual case): its stroke is not
    // in the log yet; marked when it ends. (r6: the mark went to the key's
    // press before.)
    BIT_SET(mark_pending, key);
  else
    // The key's newest fired event and trace: marked (the trace is kept)
    for (uint32_t i = 1; i <= 64 && i <= (uint16_t)(ev_head - ev_tail); i++) {
      uint8_t *ev = ev_ring[(uint16_t)(ev_head - i) & (SOUL_EVENTS - 1)];
      if (ev[0] == key && (ev[1] & 0x0F) != SOUL_EV_MARK && ev[4]) {
        if (!(ev[1] & SOUL_EV_MARKED)) {
          ev[1] |= SOUL_EV_MARKED;
          proof_count_mark(ev);
        }
        break;
      }
    }
  uint32_t best = SOUL_EV_TRACES;
  for (uint32_t i = 0; i < SOUL_EV_TRACES; i++)
    if (ev_traces[i].n && ev_traces[i].key == key &&
        (best == SOUL_EV_TRACES ||
         (int8_t)(ev_traces[i].id - ev_traces[best].id) > 0))
      best = i;
  if (best < SOUL_EV_TRACES)
    ev_traces[best].flags |= TR_MARKED;
  ev_key_t *e = &ev_keys[key];
  const ev_key_t keep = *e;
  e->flags &= (uint8_t)~(K_HAS_TRACE | K_FIRED);
  e->start_us = soul_now_us();
  ev_push(key, e, SOUL_EV_MARK, kind, 0, 0, 0, 0, 0, value, false, e->start_us);
  // (a mark is no stroke: the key's own stroke goes on)
  *e = keep;
}

ROOM_COLD bool soul_proof_command(const uint8_t *in, uint8_t *out) {
  // PROOF (0xB9): in [1] 0 get / 1 set the trial floor [2] (units, 0 = no
  // trial, at most 128) / 2 start the counts again (3, the depth floor
  // switch: soul.c); out [1] the trial floor
  // [2..5] fires [6..9] of those, refused by the trial [10..13] fires you
  // marked as misclicks [14..17] of those, refused by the trial (all u32 LE,
  // since power-up or the last start again) [18] the depth floor's units in
  // the settings (0 = SOUL_TRIAL_FLOOR) [19] bit per profile where the depth
  // floor is on [20] SOUL_TRIAL_FLOOR
  if (in[1] > 2 || (in[1] == 1 && in[2] > 128))
    return false;
  if (in[1] == 1) {
    trial_floor = in[2];
    memset(&proof, 0, sizeof(proof));
  } else if (in[1] == 2)
    memset(&proof, 0, sizeof(proof));
  out[1] = trial_floor;
  const uint32_t v[4] = {proof.fires, proof.refused, proof.marked,
                         proof.marked_refused};
  for (uint32_t i = 0; i < 4; i++)
    for (uint32_t b = 0; b < 4; b++)
      out[2 + i * 4 + b] = (uint8_t)(v[i] >> (8 * b));
  out[18] = soul_settings->floor_units;
  out[19] = soul_settings->floor_on;
  out[20] = SOUL_TRIAL_FLOOR;
  return true;
}

ROOM_COLD bool soul_ev_command(const uint8_t *in, uint8_t *out) {
  if (in[0] == 0xB4) {
    // EVENTS: in [1] 0 = read from cursor [2..3], 1 = clear; out [1..2]
    // next cursor [3] events in packet (up to 4) [4] 1 = events before the
    // cursor were lost (the log went round) [5..52] events, 12 B each
    // [53..54] events written [55..56] board time ms (low 16 bits)
    // [57..58] events kept
    if (in[1] == 1) {
      ev_tail = ev_head;
      in = NULL;
    } else if (in[1] != 0)
      return false;
    uint16_t cur = in ? (uint16_t)(in[2] | in[3] << 8) : ev_head;
    const uint16_t kept = (uint16_t)(ev_head - ev_tail);
    out[4] = 0;
    if ((uint16_t)(ev_head - cur) > kept) {
      // Older than the oldest kept (or a cursor from before a restart)
      out[4] = 1;
      cur = ev_tail;
    }
    const uint32_t n = M_MIN(4u, (uint16_t)(ev_head - cur));
    for (uint32_t i = 0; i < n; i++)
      memcpy(&out[5 + i * SOUL_EV_SIZE],
             ev_ring[(uint16_t)(cur + i) & (SOUL_EVENTS - 1)], SOUL_EV_SIZE);
    cur = (uint16_t)(cur + n);
    out[1] = (uint8_t)cur;
    out[2] = (uint8_t)(cur >> 8);
    out[3] = (uint8_t)n;
    out[53] = (uint8_t)ev_head;
    out[54] = (uint8_t)(ev_head >> 8);
    const uint16_t ms = (uint16_t)timer_read();
    out[55] = (uint8_t)ms;
    out[56] = (uint8_t)(ms >> 8);
    out[57] = (uint8_t)SOUL_EVENTS;
    out[58] = (uint8_t)(SOUL_EVENTS >> 8);
    return true;
  }
  if (in[0] == 0xB6) {
    // SNAPSHOT: in [1] 0 = read trace slot [2], 1 = clear all; out [1]
    // slots [2..] the trace (SOUL_EV_TRACE_WIRE bytes; 0 samples = empty)
    if (in[1] == 1) {
      memset(ev_traces, 0, sizeof(ev_traces));
      for (uint32_t i = 0; i < NUM_KEYS; i++) {
        ev_keys[i].flags &= (uint8_t)~K_TRACE;
        soul_ev_busy[i] = ev_keys[i].flags & K_IN;
      }
      out[1] = SOUL_EV_TRACES;
      return true;
    }
    if (in[1] != 0 || in[2] >= SOUL_EV_TRACES)
      return false;
    const ev_trace_t *t = &ev_traces[in[2]];
    uint8_t *o = &out[2];
    out[1] = SOUL_EV_TRACES;
    o[0] = t->key;
    o[1] = t->flags;
    o[2] = t->id;
    o[3] = t->pre;
    o[4] = t->n;
    o[5] = t->step;
    o[6] = t->nb_key;
    o[7] = t->nb_travel;
    o[8] = (uint8_t)t->period_us;
    o[9] = (uint8_t)(t->period_us >> 8);
    o[10] = (uint8_t)t->fire_ms;
    o[11] = (uint8_t)(t->fire_ms >> 8);
    memcpy(&o[12], t->d, SOUL_EV_TRACE_N);
    return true;
  }
  return false;
}

#endif
