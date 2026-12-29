/* Lowest point mode's learner on made-up players: one key, stepped through
 * the real core (soul_core.c) the way lps_move in test_soul.c steps it:
 * lp_effective, intent_step_cfm (with lp_rt's distances), lp_feed, once per
 * scan. One key alone: no neighbour shadow, bump guard or Echo Guard, and no
 * key filter in front of it.
 *
 * It builds against two cores with one source: the 3.4 learner (every value
 * tends lower by itself, Rapid Trigger too) and the one before it (a key
 * stays near its start values; LP_RT_MIN is how the two are told apart).
 *   make -C core bench-lp                      this core
 *   make -C core bench-lp-old OLD=/tmp/oldcore another copy of the core
 *   make -C core bench-lp-cmp OLD=/tmp/oldcore both, side by side
 *
 * EVERY PLAYER HERE IS MADE UP, NOT RECORDED FROM A PERSON. The numbers say
 * which learner wins against these models, not what a real hand will see.
 * What the results lean on most is said in the notes the bench prints.
 *
 * A player is a stream of real presses on one key with other movements mixed
 * in (the models below). Travel is 0-255 over SOUL_TRAVEL_UM.
 *   Real press: from rest on the key with constant acceleration (15-60
 *     m/s^2) up to a top speed (150-400 mm/s), to a depth of 120-250 units,
 *     held 30-300 ms, let go at 100-300 mm/s (constant). SLOW of them are
 *     slow, deliberate (top speed 30-80 mm/s), TAPS are quick light taps
 *     (peak 40-80 units, held 10-40 ms).
 *   Brush: a graze that was not meant, 8-40 units deep, 3-10 ms each way,
 *     smooth (speeds up, slows down).
 *   Sink: a resting finger sinks slowly (200-500 ms) to 10-32 units, stays
 *     0.5-3 s and rises as slowly.
 *   Bounce: at the bottom of a fast press the key rebounds 2-9 units for
 *     2-6 ms and comes back (a half sine).
 * Between movements the key is at rest for 30-200 ms.
 *
 * Measured per model, for the first FIRST (2,000) presses and for the rest:
 * the time from the start of a real press to the fire, the travel at the
 * fire, real presses that never fired, brushes and sinks that fired, extra
 * fires within one real press (let go and pressed again), presses that were
 * no longer down when the finger began to let go, the time from the start of
 * the release to the let-go, and what the key had learned at the end.
 *
 * Env: MODELS=a,b (names below; default all), KEY=home|reach|both,
 *   RT=off|on|both (on = the profile's distances are RT_OWN, 11 units),
 *   DT=us[,us] (scan period, default 500,250), NOISE=1 (the reading flickers
 *   by -1/0/+1 unit, drawn afresh for every sample), PRESSES=n (per model,
 *   20000), SEEDS=n (keys per row, each a stream of its own, added up),
 *   SEED=n, SLOW=x TAPS=x (shares of real presses, 0.10 each),
 *   SESSION=n (the keyboard is unplugged every n presses: what is kept on
 *   the keyboard stays, what is in RAM starts again; default never),
 *   SAVE=file (write the results), CMP=file (print another run's results
 *   beside this one's), DETAIL=1 (more columns), TRACE=1 (every misfire and
 *   every step the learner takes up: use with MODELS/KEY/RT/DT),
 *   TRACE=2 (every step), NOSKIP=1 (see sim_const).
 */
#include "soul_core.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef LP_RT_MIN
#define NEW_CORE 1
#define CORE_NAME "new"
#else
#define NEW_CORE 0
#define CORE_NAME "old"
#endif
// 4.0: what the key has seen is kept in lp_more_t and holds the values in
// use; the let-go distance is learned without Rapid Trigger too
#ifdef LP_ONCE_PLAIN
#define CORE_40 1
#define SIM_EV(s) ((s)->k.more.ev)
#define SIM_EFFECTIVE(s, eff, firm)                                            \
  lp_effective_key(&(s)->user, &(s)->l, &(s)->k, eff, firm)
#else
#define CORE_40 0
#define SIM_EV(s) ((s)->k.ev)
#define SIM_EFFECTIVE(s, eff, firm)                                            \
  lp_effective(&(s)->user, &(s)->l, AP_OWN, eff, firm)
#endif

#define PI 3.14159265358979323846
#define U_PER_MM (255.0 * 1000.0 / SOUL_TRAVEL_UM)
// m/s^2 -> units/ms^2, mm/s -> units/ms
#define ACC(a) ((a) * U_PER_MM / 1000.0)
#define SPD(v) ((v) * U_PER_MM / 1000.0)
// The firmware's clock at the start (as in test_soul.c)
#define T0_US 1000u
// The profile's Rapid Trigger distances when it is on
#define RT_OWN 11
// The key's own actuation point (2.0 mm; nothing uses it any more)
#define AP_OWN 128
#define FIRST 2000

//--------------------------------------------------------------------+
// Random numbers (splitmix64): the player's stream and the sensor noise are
// two streams, so the same player plays against either core
//--------------------------------------------------------------------+

typedef struct {
  uint64_t s;
} rng_t;

static uint64_t rng_next(rng_t *r) {
  uint64_t z = (r->s += 0x9E3779B97F4A7C15ull);
  z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ull;
  z = (z ^ (z >> 27)) * 0x94D049BB133111EBull;
  return z ^ (z >> 31);
}

static double rng_u(rng_t *r) {
  return (double)(rng_next(r) >> 11) * (1.0 / 9007199254740992.0);
}

static double rng_range(rng_t *r, double lo, double hi) {
  return lo + (hi - lo) * rng_u(r);
}

static int rng_int(rng_t *r, int lo, int hi) {
  return lo + (int)(rng_u(r) * (double)(hi - lo + 1));
}

//--------------------------------------------------------------------+
// What is counted
//--------------------------------------------------------------------+

enum { MV_PRESS = 0, MV_SLOW, MV_TAP, MV_BRUSH, MV_SINK, MV_KINDS };
static const char *const mv_name[MV_KINDS] = {"press", "slow press", "tap",
                                              "brush", "sink"};
#define MV_REAL(k) ((k) <= MV_TAP)

enum { CH_SPEED_UP = 0, CH_SPEED_DOWN, CH_FIRM_UP, CH_FIRM_DOWN, CH_RT_UP,
       CH_RT_DOWN, CH_N };

typedef struct {
  float *v;
  uint32_t n, cap;
} samples_t;

static void samples_add(samples_t *s, double v) {
  if (s->n == s->cap) {
    s->cap = s->cap ? s->cap * 2 : 1024;
    s->v = realloc(s->v, s->cap * sizeof(float));
    if (!s->v) {
      fprintf(stderr, "out of memory\n");
      exit(1);
    }
  }
  s->v[s->n++] = (float)v;
}

static int cmp_float(const void *a, const void *b) {
  const float x = *(const float *)a, y = *(const float *)b;
  return x < y ? -1 : x > y;
}

static double samples_mean(const samples_t *s) {
  double sum = 0;
  for (uint32_t i = 0; i < s->n; i++)
    sum += (double)s->v[i];
  return s->n ? sum / s->n : 0;
}

// (sorts)
static double samples_pct(samples_t *s, double p) {
  if (!s->n)
    return 0;
  qsort(s->v, s->n, sizeof(float), cmp_float);
  uint32_t i = (uint32_t)(p * (double)s->n);
  if (i >= s->n)
    i = s->n - 1;
  return (double)s->v[i];
}

typedef struct {
  uint32_t n[MV_KINDS];      // movements
  uint32_t fired[MV_KINDS];  // of them, fired at least once
  double fire_ms[MV_KINDS];  // summed time to the first fire
  uint32_t early;            // real presses that fired at the lowest point
  uint32_t extra;            // fires after the first within real presses
  uint32_t hold_lost;        // real presses no longer down at the release
  double depth;              // summed travel at the fire (real presses)
  double false_ms;           // time brushes and sinks held the key down
  samples_t fire, letgo;     // ms, real presses
  // What the key played with, read at the start of each real press
  double limit, firm, point, rt;
  uint32_t firm_only, vals;
  uint32_t chg[CH_N];        // steps the learner took
} agg_t;

static void agg_merge(agg_t *d, const agg_t *s) {
  for (int i = 0; i < MV_KINDS; i++) {
    d->n[i] += s->n[i];
    d->fired[i] += s->fired[i];
    d->fire_ms[i] += s->fire_ms[i];
  }
  d->early += s->early;
  d->extra += s->extra;
  d->hold_lost += s->hold_lost;
  d->depth += s->depth;
  d->false_ms += s->false_ms;
  for (uint32_t i = 0; i < s->fire.n; i++)
    samples_add(&d->fire, (double)s->fire.v[i]);
  for (uint32_t i = 0; i < s->letgo.n; i++)
    samples_add(&d->letgo, (double)s->letgo.v[i]);
  d->limit += s->limit;
  d->firm += s->firm;
  d->point += s->point;
  d->rt += s->rt;
  d->firm_only += s->firm_only;
  d->vals += s->vals;
  for (int i = 0; i < CH_N; i++)
    d->chg[i] += s->chg[i];
}

static void agg_free(agg_t *a) {
  free(a->fire.v);
  free(a->letgo.v);
  memset(a, 0, sizeof(*a));
}

//--------------------------------------------------------------------+
// One key
//--------------------------------------------------------------------+

// The movement being played
typedef struct {
  int kind;
  double start_us;   // when the finger began
  double depth;      // how deep it goes
  uint32_t fires;
  double fire_us;    // the first fire
  int fire_raw;
  bool fire_early;
  bool releasing;    // (real press) the finger has begun to let go
  bool down_at_release;
  bool letgo;        // let go since
  double release_us, letgo_us;
  double down_us;    // how long the key was down
} mv_t;

#define PHASES 4

typedef struct {
  intent_state_t st;
  soul_key_t user;
  lp_learned_t l;
  lp_key_t k;
  uint8_t rt_own; // 0 = Rapid Trigger off
  bool reach;
  uint32_t dt;
  uint64_t t;     // us since the start
  bool noise, skip;
  int trace;
  rng_t noise_rng;
  mv_t mv;
  uint64_t down_at;
  int presses;    // real presses played so far
  int replugged;  // (SESSION) at how many presses it was last plugged in
  int phase;
  agg_t agg[PHASES];
} sim_t;

static uint8_t sim_rt(const sim_t *s) {
#if NEW_CORE
  return lp_rt(&s->k, s->rt_own);
#else
  return s->rt_own;
#endif
}

// What Rapid Trigger learned (travel units added to the profile's)
static int sim_rt_learned(const sim_t *s) {
#if NEW_CORE
  return s->k.more.rt;
#else
  (void)s;
  return 0;
#endif
}

// How careful a kind has become (0-3; the old learner has no such thing)
static int sim_back(const sim_t *s, int kind) {
#if NEW_CORE
  return (s->k.more.back >> (2 * kind)) & 3;
#else
  (void)s, (void)kind;
  return 0;
#endif
}

static void sim_init(sim_t *s, bool reach, uint8_t rt_own, uint32_t dt,
                     bool noise, uint64_t seed) {
  agg_t keep[PHASES];
  memcpy(keep, s->agg, sizeof(keep));
  memset(s, 0, sizeof(*s));
  memcpy(s->agg, keep, sizeof(keep));
  const soul_key_t u = SOUL_KEY_DEFAULT;
  s->user = u;
  lp_reset_key_as(&s->k, &s->l, reach);
  s->reach = reach;
  s->rt_own = rt_own;
  s->dt = dt;
  s->noise = noise;
  s->noise_rng.s = seed ^ 0xA5A5A5A55A5A5A5Aull;
  s->skip = !getenv("NOSKIP");
}

static void trace_state(const sim_t *s) {
  printf("step %u (limit %u) firm %u rest %u", s->l.speed,
         lp_speed_limit(&s->l), s->l.firm, s->l.rest);
#if NEW_CORE
  printf(" rt %+d back %d/%d/%d seen %u/%u/%u", s->k.more.rt,
         sim_back(s, LP_K_SPEED), sim_back(s, LP_K_FIRM), sim_back(s, LP_K_RT),
         SIM_EV(s)[LP_K_SPEED], SIM_EV(s)[LP_K_FIRM], SIM_EV(s)[LP_K_RT]);
#endif
}

static void trace_head(const sim_t *s) {
  printf("  %8.1f s  press %5d  %-10s %3.0f deep: ", (double)s->t / 1e6,
         s->presses + (MV_REAL(s->mv.kind) ? 1 : 0), mv_name[s->mv.kind],
         s->mv.depth);
}

// One scan: the key is at `pos` at the end of it
static void sim_step(sim_t *s, double pos) {
  static const char *const out_name[] = {"-",       "clean",   "meant",
                                         "misclick", "dropped", "brush",
                                         "rest",    "held back"};
  s->t += s->dt;
  int raw = (int)(pos + 0.5);
  if (s->noise)
    raw += (int)(rng_next(&s->noise_rng) % 3u) - 1;
  raw = raw < 0 ? 0 : raw > 255 ? 255 : raw;
  const uint32_t now = (uint32_t)(s->t + T0_US);
  soul_key_t eff;
  uint8_t firm;
  SIM_EFFECTIVE(s, &eff, &firm);
  const uint8_t rt = sim_rt(s);
  const lp_learned_t l0 = s->l;
  const int rt0 = sim_rt_learned(s);
  const bool before = s->st.pressed;
  const bool down =
      intent_step_cfm(&s->st, &eff, firm, rt, rt, true,
                      soul_dead_zone(&eff, (uint8_t)raw), (uint8_t)raw, now,
                      false, lp_confirm_us(&s->l));
#if CORE_40
  lp_feed(&s->k, &s->l, (uint8_t)raw, rt ? rt : (uint8_t)(eff.it_lift - 1),
          &s->st, now);
#elif NEW_CORE
  lp_feed(&s->k, &s->l, (uint8_t)raw, rt, &s->st, now);
#else
  lp_feed(&s->k, &s->l, (uint8_t)raw, AP_OWN, &s->st, now);
#endif
  mv_t *m = &s->mv;
  if (down && !before) {
    s->down_at = s->t;
    if (!m->fires++) {
      m->fire_us = (double)s->t;
      m->fire_raw = raw;
      m->fire_early = s->st.by_intent;
    }
    if (s->trace && (!MV_REAL(m->kind) || m->fires > 1)) {
      trace_head(s);
      printf("%s at %d (%s, rt %u); ", MV_REAL(m->kind) ? "FIRED AGAIN" : "FIRED",
             raw, s->st.by_intent && !s->st.repress ? "lowest point"
                  : !s->st.repress                  ? "firm point"
                  : rt                              ? "Rapid Trigger"
                                                    : "after a quick lift",
             rt);
      trace_state(s);
      printf("\n");
    }
  } else if (!down && before) {
    m->down_us += (double)(s->t - s->down_at);
    if (m->releasing && !m->letgo) {
      m->letgo = true;
      m->letgo_us = (double)s->t;
    }
  }
  // What the learner did
  agg_t *a = &s->agg[s->phase];
  const int rt1 = sim_rt_learned(s);
  const bool up = s->l.speed > l0.speed || s->l.firm > l0.firm || rt1 > rt0;
  const bool dn = s->l.speed < l0.speed || s->l.firm < l0.firm || rt1 < rt0;
  if (s->l.speed != l0.speed)
    a->chg[s->l.speed > l0.speed ? CH_SPEED_UP : CH_SPEED_DOWN]++;
  if (s->l.firm != l0.firm)
    a->chg[s->l.firm > l0.firm ? CH_FIRM_UP : CH_FIRM_DOWN]++;
  if (rt1 != rt0)
    a->chg[rt1 > rt0 ? CH_RT_UP : CH_RT_DOWN]++;
  if ((up && s->trace) || ((dn || s->l.rest != l0.rest) && s->trace > 1)) {
    trace_head(s);
    printf("%s, ended as %s: step %u>%u firm %u>%u rest %u>%u rt %+d>%+d; ",
           m->fires ? (m->fire_early ? "fired at the lowest point"
                                     : "fired at the firm point")
                    : "did not fire",
           out_name[s->k.outcome < 8 ? s->k.outcome : 0], l0.speed, s->l.speed,
           l0.firm, s->l.firm, l0.rest, s->l.rest, rt0, rt1);
    trace_state(s);
    printf("\n");
  }
}

// Every time-out in the core that can run out while the key does not move:
// the first step at or after it must be played. (One that cannot matter now
// only costs a step.)
static uint64_t sim_wake(const sim_t *s, uint64_t steps) {
  const uint32_t now = (uint32_t)(s->t + T0_US);
  const struct {
    uint32_t ref, span;
  } outs[] = {
      {s->st.still_us, INTENT_REARM_US},
      {s->st.rebound.top_us, SOUL_REBOUND_US},
      {s->st.down_us, SOUL_HOLD_US},
      {s->k.still_us, LP_STILL_US},
      {s->k.deep_us, LP_MISS_HOLD_US},
      {s->k.fire_us, LP_HOLD_US},
      {s->k.fire_us, LP_HOLD_FIRM_US},
#if NEW_CORE
      {s->k.letgo_us, LP_FLUTTER_US},
      {s->st.down_us, LP_FLUTTER_US},
#endif
  };
  for (uint32_t i = 0; i < sizeof(outs) / sizeof(outs[0]); i++) {
    const uint32_t age = now - outs[i].ref;
    if (age < outs[i].span) {
      const uint64_t n = (outs[i].span - age + s->dt - 1) / s->dt;
      if (n < steps)
        steps = n;
    }
  }
  return steps;
}

// The key stays at `pos` until `until` (us). Nothing in the core counts
// scans, only time, so the scans in which nothing can happen are left out:
// all but the first and last EDGE (the speed window, and two more), and the
// ones where a time-out runs out, with EDGE after each. The results are the
// same to the last digit as with every scan played (NOSKIP=1 plays them
// all; with NOISE=1 they are all played anyway).
#define EDGE (SOUL_SPEED_WINDOW + 2)
static void sim_const(sim_t *s, double pos, uint64_t until) {
  uint64_t dense = EDGE;
  while (s->t + s->dt <= until) {
    const uint64_t left = (until - s->t) / s->dt;
    if (s->noise || !s->skip || dense || left <= EDGE + 1) {
      sim_step(s, pos);
      if (dense)
        dense--;
      continue;
    }
    // The next scan that matters: the last one before the closing EDGE, or
    // sooner if a time-out runs out
    const uint64_t n = sim_wake(s, left - EDGE);
    s->t += (n - 1) * s->dt;
    sim_step(s, pos);
    dense = EDGE;
  }
}

// Smooth movement (speeds up, slows down), as lps_ease in test_soul.c
static void sim_ease(sim_t *s, double from, double to, double ms) {
  const double t0 = (double)s->t, span = ms * 1000.0;
  for (;;) {
    const double x = ((double)(s->t + s->dt) - t0) / span;
    if (x >= 1.0)
      break;
    sim_step(s, from + (to - from) * x * x * x * (10 - 15 * x + 6 * x * x));
  }
  sim_step(s, to);
}

// The keyboard is unplugged and plugged in again: what is kept on it (the
// learned values) is loaded as the firmware loads it, the rest starts again
static void sim_replug(sim_t *s) {
  const lp_learned_t l = s->l;
#if NEW_CORE
  const lp_more_t more = s->k.more;
#endif
  lp_reset_key_as(&s->k, &s->l, s->reach);
  s->l = l;
#if NEW_CORE
  lp_load(&s->k, &more);
#endif
  memset(&s->st, 0, sizeof(s->st));
  if (s->trace) {
    printf("  %8.1f s  press %5d  plugged in again: ", (double)s->t / 1e6, s->presses);
    trace_state(s);
    printf("\n");
  }
}

static void mv_begin(sim_t *s, int kind, double start_us, double depth) {
  memset(&s->mv, 0, sizeof(s->mv));
  s->mv.kind = kind;
  s->mv.start_us = start_us;
  s->mv.depth = depth;
  if (MV_REAL(kind)) {
    // What the key plays with as the press begins
    agg_t *a = &s->agg[s->phase];
    soul_key_t eff;
    uint8_t firm;
    SIM_EFFECTIVE(s, &eff, &firm);
    a->limit += lp_speed_limit(&s->l);
    a->firm += firm;
    a->point += eff.it_point;
    a->rt += sim_rt(s);
    a->firm_only += lp_firm_only(&s->l);
    a->vals++;
  }
}

static void mv_end(sim_t *s) {
  agg_t *a = &s->agg[s->phase];
  mv_t *m = &s->mv;
  if (s->st.pressed) {
    // (still down at the end of its time: counted up to here)
    m->down_us += (double)(s->t - s->down_at);
    s->down_at = s->t;
  }
  a->n[m->kind]++;
  if (m->fires) {
    a->fired[m->kind]++;
    a->fire_ms[m->kind] += (m->fire_us - m->start_us) / 1000.0;
  }
  if (!MV_REAL(m->kind)) {
    a->false_ms += m->down_us / 1000.0;
    return;
  }
  if (m->fires) {
    samples_add(&a->fire, (m->fire_us - m->start_us) / 1000.0);
    a->depth += m->fire_raw;
    a->early += m->fire_early;
    a->extra += m->fires - 1;
    if (!m->down_at_release)
      a->hold_lost++;
    else if (m->letgo)
      samples_add(&a->letgo, (m->letgo_us - m->release_us) / 1000.0);
  }
}

//--------------------------------------------------------------------+
// The player
//--------------------------------------------------------------------+

// What a player does besides pressing
typedef struct {
  double brush;         // share of strokes that are brushes
  int sink_lo, sink_hi; // a resting finger every so many presses (0: never)
  double bounce;        // share of fast presses that bounce at the bottom
  int rare_lo, rare_hi; // one brush or sink every so many presses (0: never)
} habit_t;

#define SEGS 3
typedef struct {
  const char *name, *what;
  struct {
    habit_t h;
    int presses; // out of 20,000 (PRESSES scales them)
  } seg[SEGS];
  // Presses after which a new part of the results begins (besides FIRST)
  int cut[PHASES - 2];
  const char *part[PHASES];
} model_t;

#define H_CLEAN {0, 0, 0, 0, 0, 0}
#define H_MIXED {0.03, 20, 60, 0.20, 0, 0}
static const model_t models[] = {
    {"clean", "only real presses", {{H_CLEAN, 20000}}, {0}, {0}},
    {"brush2", "2 % of strokes are brushes", {{{0.02, 0, 0, 0, 0, 0}, 20000}}, {0}, {0}},
    {"brush10", "10 % of strokes are brushes", {{{0.10, 0, 0, 0, 0, 0}, 20000}}, {0}, {0}},
    {"resting", "a resting finger sinks every 20-60 presses",
     {{{0, 20, 60, 0, 0, 0}, 20000}}, {0}, {0}},
    {"bounce", "every fast press bounces at the bottom",
     {{{0, 0, 0, 1.0, 0, 0}, 20000}}, {0}, {0}},
    {"bounce10", "1 fast press in 10 bounces at the bottom",
     {{{0, 0, 0, 0.10, 0, 0}, 20000}}, {0}, {0}},
    {"mixed", "3 % brushes, a resting finger, 1 fast press in 5 bounces",
     {{H_MIXED, 20000}}, {0}, {0}},
    {"habit", "mixed for 5,000 presses, clean for 15,000, mixed for 5,000",
     {{H_MIXED, 5000}, {H_CLEAN, 15000}, {H_MIXED, 5000}},
     {5000, 20000},
     {"first", "mixed", "clean", "again"}},
    {"rare", "one brush or sink every 300-1,000 presses",
     {{{0, 0, 0, 0, 300, 1000}, 20000}}, {0}, {0}},
};
#define MODELS ((int)(sizeof(models) / sizeof(models[0])))

static double SLOW = 0.10, TAPS = 0.10;
static int SESSION = 0;
static double SCALE = 1.0; // PRESSES / 20000

static int scaled(int presses) {
  const int n = (int)(presses * SCALE + 0.5);
  return presses && n < 1 ? 1 : n;
}

static int model_phase(const model_t *m, int presses) {
  if (presses < FIRST)
    return 0;
  int p = 1;
  for (int i = 0; i < PHASES - 2; i++)
    if (m->cut[i] && presses >= scaled(m->cut[i]))
      p = i + 2;
  return p;
}

static uint64_t us(double ms) { return (uint64_t)(ms * 1000.0 + 0.5); }

static void play_brush(sim_t *s, rng_t *r) {
  const double depth = rng_range(r, 8, 40);
  const double down = rng_range(r, 3, 10), up = rng_range(r, 3, 10);
  const double gap = rng_range(r, 30, 200);
  mv_begin(s, MV_BRUSH, (double)s->t, depth);
  sim_ease(s, 0, depth, down);
  sim_ease(s, depth, 0, up);
  sim_const(s, 0, s->t + us(gap));
  mv_end(s);
}

static void play_sink(sim_t *s, rng_t *r) {
  const double depth = rng_range(r, 10, 32);
  const double down = rng_range(r, 200, 500), stay = rng_range(r, 500, 3000);
  const double up = rng_range(r, 200, 500), gap = rng_range(r, 30, 200);
  mv_begin(s, MV_SINK, (double)s->t, depth);
  sim_ease(s, 0, depth, down);
  sim_const(s, depth, s->t + us(stay));
  sim_ease(s, depth, 0, up);
  sim_const(s, 0, s->t + us(gap));
  mv_end(s);
}

static void play_press(sim_t *s, rng_t *r, const habit_t *h) {
  // (every number is drawn for every press, so the stream does not depend
  // on the kind of press)
  const double kind_u = rng_u(r);
  const double acc = ACC(rng_range(r, 15, 60));
  const double fast = SPD(rng_range(r, 150, 400));
  const double slow = SPD(rng_range(r, 30, 80));
  const double deep = rng_range(r, 120, 250), light = rng_range(r, 40, 80);
  const double hold = rng_range(r, 30, 300), brief = rng_range(r, 10, 40);
  const double rise = SPD(rng_range(r, 100, 300));
  const double bounce_u = rng_u(r);
  const double bounce = rng_range(r, 2, 9), bounce_ms = rng_range(r, 2, 6);
  const double gap = rng_range(r, 30, 200);
  // The finger starts somewhere between two scans
  const double start = (double)s->t + rng_u(r) * s->dt;
  const int kind = kind_u < SLOW ? MV_SLOW : kind_u < SLOW + TAPS ? MV_TAP : MV_PRESS;
  const double top = kind == MV_SLOW ? slow : fast;
  const double depth = kind == MV_TAP ? light : deep;
  const double held = kind == MV_TAP ? brief : hold;
  mv_begin(s, kind, start, depth);
  // Down: constant acceleration up to the top speed, then that speed
  const double t_top = top / acc;
  for (;;) {
    const double t = ((double)(s->t + s->dt) - start) / 1000.0;
    const double x = t <= t_top ? 0.5 * acc * t * t
                                : 0.5 * top * t_top + top * (t - t_top);
    if (x >= depth)
      break;
    sim_step(s, x);
  }
  sim_step(s, depth);
  const uint64_t bottom = s->t;
  if (kind == MV_PRESS && bounce_u < h->bounce) {
    const double span = bounce_ms * 1000.0;
    for (;;) {
      const double x = (double)(s->t + s->dt - bottom) / span;
      if (x >= 1.0)
        break;
      sim_step(s, depth - bounce * sin(PI * x));
    }
  }
  sim_const(s, depth, bottom + us(held));
  // Up
  s->mv.releasing = true;
  s->mv.release_us = (double)s->t;
  s->mv.down_at_release = s->st.pressed;
  const uint64_t top_us = s->t;
  for (;;) {
    const double x = depth - rise * (double)(s->t + s->dt - top_us) / 1000.0;
    if (x <= 0)
      break;
    sim_step(s, x);
  }
  sim_const(s, 0, s->t + us(gap));
  mv_end(s);
  s->presses++;
}

static void play(sim_t *s, const model_t *m, rng_t *r) {
  for (int g = 0; g < SEGS; g++) {
    const habit_t *h = &m->seg[g].h;
    const int end = s->presses + scaled(m->seg[g].presses);
    int sink = h->sink_lo ? s->presses + rng_int(r, h->sink_lo, h->sink_hi) : -1;
    int rare = h->rare_lo ? s->presses + rng_int(r, h->rare_lo, h->rare_hi) : -1;
    while (s->presses < end) {
      s->phase = model_phase(m, s->presses);
      if (SESSION && s->presses && s->presses % SESSION == 0 && s->presses != s->replugged) {
        s->replugged = s->presses;
        sim_replug(s);
        sim_const(s, 0, s->t + us(20));
      }
      if (sink >= 0 && s->presses >= sink) {
        play_sink(s, r);
        sink = s->presses + rng_int(r, h->sink_lo, h->sink_hi);
      } else if (rare >= 0 && s->presses >= rare) {
        if (rng_u(r) < 0.5)
          play_brush(s, r);
        else
          play_sink(s, r);
        rare = s->presses + rng_int(r, h->rare_lo, h->rare_hi);
      } else if (h->brush > 0 && rng_u(r) < h->brush) {
        play_brush(s, r);
      } else {
        play_press(s, r, h);
      }
    }
  }
}

//--------------------------------------------------------------------+
// Results
//--------------------------------------------------------------------+

enum {
  R_PRESSES = 0,
  R_FIRE,       // ms from the start of a real press to the fire, mean
  R_FIRE95,
  R_FIRE_FAST,  // the same for each kind of press
  R_FIRE_SLOW,
  R_FIRE_TAP,
  R_DEPTH,      // travel at the fire, mean
  R_EARLY,      // % of real presses fired at the lowest point
  R_NEVER,      // real presses that never fired
  R_NEVER_TAP,  // of them, quick light taps
  R_BRUSHES,
  R_BRUSH_FIRED,
  R_SINKS,
  R_SINK_FIRED,
  R_FALSE_MS,   // time brushes and sinks held the key down
  R_EXTRA,
  R_HOLD_LOST,
  R_LETGO,      // ms from the start of the release to the let-go, mean
  R_LETGO95,
  R_LIMIT,      // what the key played with, mean over the presses
  R_FIRM,
  R_POINT,
  R_RT,
  R_FIRM_ONLY,  // % of presses played "firm only"
  R_CHG,        // steps the learner took (CH_N of them)
  R_END_STEP = R_CHG + CH_N, // at the end of the stream (mean over SEEDS)
  R_END_LIMIT,
  R_END_FIRM,
  R_END_REST,
  R_END_RT,
  R_END_BACK,   // 3: speed, firm, Rapid Trigger
  R_N = R_END_BACK + 3,
};

typedef struct {
  char label[64]; // model|key|rt|dt|noise|part
  double v[R_N];
} row_t;

typedef struct {
  row_t *r;
  uint32_t n, cap;
} rows_t;

static rows_t mine, theirs;
static char theirs_name[16] = "";

static row_t *rows_add(rows_t *t) {
  if (t->n == t->cap) {
    t->cap = t->cap ? t->cap * 2 : 64;
    t->r = realloc(t->r, t->cap * sizeof(row_t));
    if (!t->r) {
      fprintf(stderr, "out of memory\n");
      exit(1);
    }
  }
  row_t *r = &t->r[t->n++];
  memset(r, 0, sizeof(*r));
  return r;
}

static const row_t *rows_find(const rows_t *t, const char *label) {
  for (uint32_t i = 0; i < t->n; i++)
    if (!strcmp(t->r[i].label, label))
      return &t->r[i];
  return NULL;
}

static void row_fill(row_t *row, agg_t *a, const double *end) {
  double *v = row->v;
  const uint32_t real = a->n[MV_PRESS] + a->n[MV_SLOW] + a->n[MV_TAP];
  const uint32_t fired = a->fired[MV_PRESS] + a->fired[MV_SLOW] + a->fired[MV_TAP];
  v[R_PRESSES] = real;
  v[R_FIRE] = samples_mean(&a->fire);
  v[R_FIRE95] = samples_pct(&a->fire, 0.95);
  v[R_FIRE_FAST] = a->fired[MV_PRESS] ? a->fire_ms[MV_PRESS] / a->fired[MV_PRESS] : 0;
  v[R_FIRE_SLOW] = a->fired[MV_SLOW] ? a->fire_ms[MV_SLOW] / a->fired[MV_SLOW] : 0;
  v[R_FIRE_TAP] = a->fired[MV_TAP] ? a->fire_ms[MV_TAP] / a->fired[MV_TAP] : 0;
  v[R_DEPTH] = fired ? a->depth / fired : 0;
  v[R_EARLY] = fired ? 100.0 * a->early / fired : 0;
  v[R_NEVER] = real - fired;
  v[R_NEVER_TAP] = a->n[MV_TAP] - a->fired[MV_TAP];
  v[R_BRUSHES] = a->n[MV_BRUSH];
  v[R_BRUSH_FIRED] = a->fired[MV_BRUSH];
  v[R_SINKS] = a->n[MV_SINK];
  v[R_SINK_FIRED] = a->fired[MV_SINK];
  v[R_FALSE_MS] = a->false_ms;
  v[R_EXTRA] = a->extra;
  v[R_HOLD_LOST] = a->hold_lost;
  v[R_LETGO] = samples_mean(&a->letgo);
  v[R_LETGO95] = samples_pct(&a->letgo, 0.95);
  v[R_LIMIT] = a->vals ? a->limit / a->vals : 0;
  v[R_FIRM] = a->vals ? a->firm / a->vals : 0;
  v[R_POINT] = a->vals ? a->point / a->vals : 0;
  v[R_RT] = a->vals ? a->rt / a->vals : 0;
  v[R_FIRM_ONLY] = a->vals ? 100.0 * a->firm_only / a->vals : 0;
  for (int i = 0; i < CH_N; i++)
    v[R_CHG + i] = a->chg[i];
  memcpy(&v[R_END_STEP], end, (R_N - R_END_STEP) * sizeof(double));
}

static int SEEDS = 1, DETAIL = 0, TRACE = 0;
static uint64_t SEED = 1;

// One row of the tables: a model on a key, SEEDS keys added up
static void run(const model_t *m, int model_i, bool reach, bool rt_on,
                uint32_t dt, bool noise) {
  static sim_t s;
  double end[R_N - R_END_STEP] = {0};
  if (TRACE)
    printf("trace: %s, %s key, Rapid Trigger %s, %u us, %s core\n", m->name,
           reach ? "reach" : "home", rt_on ? "on" : "off", dt, CORE_NAME);
  for (int seed = 0; seed < SEEDS; seed++) {
    // The same player for both keys, both cores, Rapid Trigger on and off
    const uint64_t sd =
        (SEED + (uint64_t)seed) * (uint64_t)1000003 + (uint64_t)model_i * (uint64_t)7919;
    rng_t r = {sd};
    sim_init(&s, reach, rt_on ? RT_OWN : 0, dt, noise, sd);
    s.trace = TRACE;
    // (the key at rest before the first press)
    sim_const(&s, 0, us(20));
    play(&s, m, &r);
    end[0] += s.l.speed;
    end[1] += lp_speed_limit(&s.l);
    end[2] += s.l.firm;
    end[3] += s.l.rest;
    end[4] += sim_rt_learned(&s);
    for (int i = 0; i < 3; i++)
      end[5 + i] += sim_back(&s, i);
    if (TRACE) {
      printf("  at the end: ");
      trace_state(&s);
      printf("\n");
    }
  }
  for (uint32_t i = 0; i < sizeof(end) / sizeof(end[0]); i++)
    end[i] /= SEEDS;
  // The parts: the first presses, the rest, and a model's own parts
  char base[48];
  snprintf(base, sizeof(base), "%s|%s|%s|%u|%d", m->name, reach ? "reach" : "home",
           rt_on ? "on" : "off", dt, noise ? 1 : 0);
  static agg_t rest;
  for (int p = 1; p < PHASES; p++)
    agg_merge(&rest, &s.agg[p]);
  row_t *row = rows_add(&mine);
  snprintf(row->label, sizeof(row->label), "%s|first", base);
  row_fill(row, &s.agg[0], end);
  row = rows_add(&mine);
  snprintf(row->label, sizeof(row->label), "%s|rest", base);
  row_fill(row, &rest, end);
  if (m->part[1])
    for (int p = 1; p < PHASES; p++) {
      row = rows_add(&mine);
      snprintf(row->label, sizeof(row->label), "%s|%s", base, m->part[p]);
      row_fill(row, &s.agg[p], end);
    }
  agg_free(&rest);
  for (int p = 0; p < PHASES; p++)
    agg_free(&s.agg[p]);
}

static void rows_save(const rows_t *t, const char *path) {
  FILE *f = fopen(path, "w");
  if (!f) {
    fprintf(stderr, "cannot write %s\n", path);
    exit(1);
  }
  fprintf(f, "bench_lp 1 %s %d\n", CORE_NAME, R_N);
  for (uint32_t i = 0; i < t->n; i++) {
    fprintf(f, "%s", t->r[i].label);
    for (int j = 0; j < R_N; j++)
      fprintf(f, " %.9g", t->r[i].v[j]);
    fprintf(f, "\n");
  }
  fclose(f);
}

static void rows_load(rows_t *t, const char *path) {
  FILE *f = fopen(path, "r");
  int n = 0;
  if (!f || fscanf(f, "bench_lp 1 %15s %d", theirs_name, &n) != 2 || n != R_N) {
    fprintf(stderr, "cannot read %s (CMP)\n", path);
    exit(1);
  }
  for (;;) {
    row_t row;
    memset(&row, 0, sizeof(row));
    if (fscanf(f, "%63s", row.label) != 1)
      break;
    for (int j = 0; j < R_N; j++)
      if (fscanf(f, "%lf", &row.v[j]) != 1) {
        fprintf(stderr, "%s is cut short\n", path);
        exit(1);
      }
    *rows_add(t) = row;
  }
  fclose(f);
}

static void cell_fired(char *out, size_t size, double fired, double of) {
  if (of <= 0)
    snprintf(out, size, "-");
  else
    snprintf(out, size, "%.0f (%.0f)", fired, 1000.0 * fired / of);
}

static void print_row(const char *who, const double *v, bool is_new) {
  char brush[24], sink[24], endv[96];
  cell_fired(brush, sizeof(brush), v[R_BRUSH_FIRED], v[R_BRUSHES]);
  cell_fired(sink, sizeof(sink), v[R_SINK_FIRED], v[R_SINKS]);
  char num[8][12];
  for (int i = 0; i < 8; i++) {
    const double x = v[R_END_STEP + i];
    if (i == 4)
      SEEDS > 1 ? snprintf(num[i], sizeof(num[i]), "%+.1f", x)
                : snprintf(num[i], sizeof(num[i]), "%+.0f", x);
    else
      SEEDS > 1 ? snprintf(num[i], sizeof(num[i]), "%.1f", x)
                : snprintf(num[i], sizeof(num[i]), "%.0f", x);
  }
  if (is_new)
    snprintf(endv, sizeof(endv), "%s %s %s %s %s/%s/%s", num[1], num[2], num[3],
             num[4], num[5], num[6], num[7]);
  else
    snprintf(endv, sizeof(endv), "%s %s %s", num[1], num[2], num[3]);
  printf("%-3s |%6.2f %6.2f %5.1f |%5.0f |%10s |%10s |%5.0f %5.0f |%6.2f %6.2f | %s\n",
         who, v[R_FIRE], v[R_FIRE95], v[R_DEPTH], v[R_NEVER], brush, sink,
         v[R_EXTRA], v[R_HOLD_LOST], v[R_LETGO], v[R_LETGO95], endv);
  if (DETAIL)
    printf("%44s fire fast/slow/tap %.2f/%.2f/%.2f ms, %.0f %% at the lowest point, "
           "taps never fired %.0f, false key-down %.0f ms; played with limit %.1f "
           "point %.1f firm %.1f rt %.1f, firm only %.0f %%; steps speed +%.0f -%.0f "
           "firm +%.0f -%.0f rt +%.0f -%.0f\n",
           "", v[R_FIRE_FAST], v[R_FIRE_SLOW], v[R_FIRE_TAP], v[R_EARLY],
           v[R_NEVER_TAP], v[R_FALSE_MS], v[R_LIMIT], v[R_POINT], v[R_FIRM], v[R_RT],
           v[R_FIRM_ONLY], v[R_CHG + CH_SPEED_UP], v[R_CHG + CH_SPEED_DOWN],
           v[R_CHG + CH_FIRM_UP], v[R_CHG + CH_FIRM_DOWN], v[R_CHG + CH_RT_UP],
           v[R_CHG + CH_RT_DOWN]);
}

// One table: the rows of one scan period whose part is `part` (NULL: the
// parts a model has of its own)
static void print_table(uint32_t dt, bool noise, const char *part) {
  bool head = false;
  for (uint32_t i = 0; i < mine.n; i++) {
    const row_t *row = &mine.r[i];
    char model[16], key[8], rt[8], what[16];
    unsigned row_dt, row_noise;
    if (sscanf(row->label, "%15[^|]|%7[^|]|%7[^|]|%u|%u|%15[^\n]", model, key, rt,
               &row_dt, &row_noise, what) != 6 ||
        row_dt != dt || row_noise != (noise ? 1u : 0u))
      continue;
    const bool own = strcmp(what, "first") && strcmp(what, "rest");
    if (part ? strcmp(what, part) != 0 : !own)
      continue;
    if (!head) {
      head = true;
      printf("\n%s, scan every %u us%s\n",
             !part                    ? "The habit change, part by part"
             : !strcmp(part, "first") ? "The first 2,000 presses"
                                      : "The rest (after the first 2,000 presses)",
             dt, noise ? ", noisy readings" : "");
      printf("%-9s %-5s %-3s %-11s %-3s |fire ms    p95 depth |never |brush fired| sink fired"
             "|extra  lost |let-go    p95 | at the end\n",
             "model", "key", "RT", part ? "presses" : "part", "");
    }
    char lead[48];
    if (part)
      snprintf(lead, sizeof(lead), "%-9s %-5s %-3s %-11.0f", model, key, rt, row->v[R_PRESSES]);
    else
      snprintf(lead, sizeof(lead), "%-9s %-5s %-3s %-11s", model, key, rt, what);
    const row_t *other = rows_find(&theirs, row->label);
    if (other) {
      printf("%s ", lead);
      print_row(theirs_name, other->v, !strcmp(theirs_name, "new"));
      printf("%*s ", (int)strlen(lead), "");
    } else {
      printf("%s ", lead);
    }
    print_row(CORE_NAME, row->v, NEW_CORE);
  }
}

static bool listed(const char *list, const char *name) {
  if (!list || !*list || !strcmp(list, "both") || !strcmp(list, "all"))
    return true;
  const size_t n = strlen(name);
  for (const char *p = list; *p;) {
    const char *e = strchr(p, ',');
    const size_t len = e ? (size_t)(e - p) : strlen(p);
    if (len == n && !strncmp(p, name, n))
      return true;
    p += len + (e ? 1 : 0);
  }
  return false;
}

int main(void) {
  const char *e;
  if ((e = getenv("SEEDS")))
    SEEDS = atoi(e) > 0 ? atoi(e) : 1;
  if ((e = getenv("SEED")))
    SEED = (uint64_t)strtoull(e, NULL, 10);
  if ((e = getenv("PRESSES")))
    SCALE = atof(e) / 20000.0;
  if ((e = getenv("SLOW")))
    SLOW = atof(e);
  if ((e = getenv("TAPS")))
    TAPS = atof(e);
  if ((e = getenv("SESSION")))
    SESSION = atoi(e) > 0 ? atoi(e) : 0;
  if ((e = getenv("DETAIL")))
    DETAIL = atoi(e);
  if ((e = getenv("TRACE")))
    TRACE = atoi(e);
  const bool noise = getenv("NOISE") && atoi(getenv("NOISE"));
  const char *dts = getenv("DT") ? getenv("DT") : "500,250";
  if ((e = getenv("CMP")))
    rows_load(&theirs, e);

  printf("Lowest point mode: the %s learner on made-up players (not recorded "
         "from people)\n", CORE_NAME);
  printf("%d real presses per model (%d keys per row), %.0f %% slow, %.0f %% "
         "quick light taps; Rapid Trigger on = %d units\n",
         scaled(20000), SEEDS, SLOW * 100, TAPS * 100, RT_OWN);
  if (SESSION)
    printf("The keyboard is unplugged and plugged in again every %d presses\n", SESSION);
  for (int i = 0; i < MODELS; i++)
    if (listed(getenv("MODELS"), models[i].name))
      printf("  %-9s %s\n", models[i].name, models[i].what);
  printf("Columns: fire ms = start of a real press to the fire (mean, 95th "
         "percentile); depth = travel at the fire (255 = %.1f mm);\n"
         "never = real presses that never fired; brush / sink fired = how "
         "many fired (per 1,000 of them); extra = fires after the first\n"
         "within one real press; lost = presses no longer down when the "
         "finger began to let go; let-go ms = start of the release to the\n"
         "let-go; at the end = speed limit (units/ms), firm point, rest"
         "%s\n",
         SOUL_TRAVEL_UM / 1000.0,
         NEW_CORE || !strcmp(theirs_name, "new")
             ? ",\nRapid Trigger learned (units), how careful (speed/firm/Rapid Trigger, 0-3)"
             : "");

  uint32_t dt_list[4];
  int dt_n = 0;
  for (const char *p = dts; *p && dt_n < 4;) {
    const long v = strtol(p, NULL, 10);
    if (v >= (long)SOUL_SPEED_MIN_DT_US && v <= 2000)
      dt_list[dt_n++] = (uint32_t)v;
    const char *c = strchr(p, ',');
    if (!c)
      break;
    p = c + 1;
  }
  for (int d = 0; d < dt_n; d++) {
    for (int i = 0; i < MODELS; i++) {
      if (!listed(getenv("MODELS"), models[i].name))
        continue;
      for (int reach = 0; reach < 2; reach++) {
        if (!listed(getenv("KEY"), reach ? "reach" : "home"))
          continue;
        for (int rt = 0; rt < 2; rt++)
          if (listed(getenv("RT"), rt ? "on" : "off"))
            run(&models[i], i, reach, rt, dt_list[d], noise);
      }
    }
    print_table(dt_list[d], noise, "rest");
    print_table(dt_list[d], noise, "first");
    print_table(dt_list[d], noise, NULL);
  }
  printf("\nThese players are made up. What the results lean on most: how many "
         "presses are quick light taps (TAPS: with none the\nnew learner gets "
         "much stricter with brushes) and slow ones (SLOW: they fire at the "
         "firm point); how deep a resting finger\nsinks (10-32 units here: a "
         "firm point under that is only as safe as what the key remembers); "
         "how far a key bounces (2-9\nunits, against a quick lift of %u and "
         "Rapid Trigger %d); brushes as fast as presses. Not played: other "
         "keys (neighbour\nshadow, bump guard, Echo Guard), the key filter and "
         "its Rapid Trigger guard, a press that starts on a sunk key.\n",
         (unsigned)((soul_key_t)SOUL_KEY_DEFAULT).it_lift, RT_OWN);
  if ((e = getenv("SAVE")))
    rows_save(&mine, e);
  return 0;
}
