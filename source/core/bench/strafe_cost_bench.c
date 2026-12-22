/* "Fingers or settings?" benchmark (round 5, candidate P1).
 *
 * For every counter-strafe switch (A->D, D->A, W->S, S->W) it splits the
 * time from "the old key's finger starts to lift" to "the game sees only the
 * new direction" into three parts:
 *
 *   fingers  : when a perfect keyboard (no filter, reacts after 0.1 mm of
 *              true travel) would have shown the new direction alone
 *   firmware : what the board's sensing adds that no setting can remove
 *              (scan, spike gate, EMA filter, ADC -> travel table, noise
 *              floor): the same 0.1 mm rule on the travel the firmware sees
 *   settings : the rest. Actuation point, Rapid Trigger down / up,
 *              Continuous, Intent Trigger, dead zones, SOCD, Lowest point
 *              mode, and the fixed guards they bring (hold guard, Rapid
 *              Trigger noise guard, rebound guard).
 *
 * The keys run through the REAL core (soul_core.c: intent_step_cfm,
 * soul_letgo, soul_rebound_*, soul_dead_zone, lp_effective, Key Print) the
 * way fw/src/matrix.c (matrix_scan_key, Soul AT32 vendor build = MAD Light)
 * feeds it: ADC counts with noise -> spike gate -> EMA filter (1/8, 3/4 past
 * 64 counts) -> distance_lut (copied from fw/include/distance.h at build
 * time) -> Key Print -> dead zones -> noise floor -> Intent path, or the
 * plain / Rapid Trigger path (copied from matrix.c, calling the core's
 * soul_letgo and rebound guard). SOCD = Null Bind "last input wins"
 * (advanced_keys.c) or none.
 *
 * EVERY FINGER MOVEMENT HERE IS A MODEL, NOT A MEASUREMENT. Strokes are
 * minimum-jerk (Flash and Hogan 1985). Press and lift durations follow
 * echo_bench.c (press 8-35 ms over the travel, lift 6-18 ms), which gives
 * peak fingertip speeds of 0.2-0.9 m/s, around the 0.3-0.7 m/s measured in
 * typing (Rempel et al., "A method of measuring fingertip loading during
 * keyboard use", J Biomech 1994). Hold tremor 8-12 Hz (physiological
 * tremor), as echo_bench.c. Three players: FAST, AVG, SLOPPY (see players[]).
 *
 * After the measurement it runs the feature: an advisor that sees only what
 * the keyboard already has (Key Print summary per key, unfired strokes, the
 * A/D and W/S pair stats, the key's settings), predicts per key what each
 * setting costs in ms, proposes the cheapest safe change, and the bench
 * replays the same players with the advice applied, counting false fires
 * (resting finger, brushes, hold chatter) before and after.
 *
 * Env: EPIS=n (switch episodes per player and profile, default 600),
 * REST=n (10 s rest runs per player and profile, default 40), DT=us (scan,
 * 645), NOISE=counts (sensor noise sd, 1.2), NFLOOR=counts (noise floor,
 * 6), SPAN=counts (rest to bottom, 700), SOCD=0|1 (force SOCD last on every
 * profile), ONLY=player index, CSV=1 (one line per switch on stdout),
 * QUICK=1 (profiles only: no one-setting-at-a-time runs, no advice),
 * FIXTURE=path (each advice also as a JSON line, see fix_quantize).
 * Build and run: make -C core bench-strafe
 */
#include "../soul_core.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* distance_lut[] from fw/include/distance.h (the Makefile cuts it out) */
#include "strafe_lut.h"
#define LUT_N ((int)(sizeof(distance_lut) / sizeof(distance_lut[0])))

#define MM(u) ((double)(u) * 4.0 / 255.0)
#define U_OF_MM(mm) ((uint8_t)lround((mm) * 255.0 / 4.0))
#define REF_UNITS 6.4 /* 0.1 mm: the "perfect keyboard" reacts here */

static uint32_t DT = 645;
static double NOISE = 1.2, SPAN = 700, REST_ADC = 1500;
static int QUICK = 0, NFLOOR = 6, EPIS = 600, REST_RUNS = 40, FORCE_SOCD = 0, ONLY = -1,
           CSV = 0;

/* ---------- random ---------- */
static uint64_t rs;
static void seed(uint64_t s) { rs = s * 0x9E3779B97F4A7C15ull ^ 0xD1B54A32D192ED03ull; if (!rs) rs = 1; }
static double urand(void) {
  rs ^= rs << 13; rs ^= rs >> 7; rs ^= rs << 17;
  return (double)(rs >> 11) / 9007199254740992.0;
}
static double U(double a, double b) { return a + (b - a) * urand(); }
static double gauss(void) {
  double u1 = urand(), u2 = urand();
  if (u1 < 1e-12) u1 = 1e-12;
  return sqrt(-2 * log(u1)) * cos(2 * M_PI * u2);
}
static double smooth(double x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return x * x * x * (10 - 15 * x + 6 * x * x);
}
/* inverse of smooth on [0,1] (bisection) */
static double ismooth(double y) {
  if (y <= 0) return 0;
  if (y >= 1) return 1;
  double lo = 0, hi = 1;
  for (int i = 0; i < 50; i++) { double m = (lo + hi) / 2; if (smooth(m) < y) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

/* ---------- players ---------- */
typedef struct {
  const char *name;
  double td[2], depth[2], tu[2], rest_after[2]; /* press ms, depth units, lift ms, rest after lift */
  double delta[2];                              /* new press start - old lift start, ms */
  double hold[2], trem[2];                      /* hold ms, hold tremor units (upward) */
  double preload[2], rtrem[2];                  /* resting finger on the idle key: units */
  double brush_d[2], brush_rate;                /* brushes: depth units, per second */
  double settle_d;                              /* finger settling deeper now and then */
} player_t;

static const player_t players[] = {
    /* fast, clean: bottoms out, lifts fully, switches within ~10 ms */
    {"FAST", {8, 14}, {230, 255}, {6, 10}, {0, 2}, {-8, 12}, {150, 500}, {1, 3},
     {0, 3}, {0.5, 1.5}, {10, 25}, 0.3, 4},
    /* average ranked player: echo_bench's ranges */
    {"AVG", {12, 25}, {170, 255}, {8, 16}, {0, 6}, {-20, 25}, {100, 600}, {1, 5},
     {0, 6}, {1, 3}, {10, 30}, 0.5, 8},
    /* sloppy: slow, shallow, lazy lifts that stay on the key, wide timing */
    {"SLOPPY", {20, 45}, {110, 255}, {15, 35}, {0, 20}, {-40, 40}, {80, 700}, {2, 8},
     {0, 10}, {1, 4}, {15, 35}, 0.8, 14},
};
#define NPLAYERS ((int)(sizeof(players) / sizeof(players[0])))

/* ---------- settings ---------- */
enum { PATH_INTENT, PATH_PLAIN };
typedef struct {
  const char *name;
  uint8_t ap, rt_down, rt_up; bool continuous;
  soul_key_t soul; /* flags (intent / ultra), it_*, dead zones */
  bool lowest;     /* Lowest point mode */
  int socd;        /* 0 none, 1 last input wins */
} profile_t;

static soul_key_t soul_flags(uint8_t flags) {
  soul_key_t k = SOUL_KEY_DEFAULT;
  k.flags = flags;
  return k;
}

/* ---------- a key's movement in one episode ---------- */
typedef struct {
  double t_press, td, depth, hold_end, tu, rest_after; /* t_press < 0: never pressed */
  double pre, rA, rf, rph;   /* resting finger: preload, tremor amplitude, Hz, phase */
  double hA, hf, hph;        /* hold tremor */
  double nb; double bt[64], bd[64], bdn[64], bup[64]; /* brushes */
} motion_t;

static double motion_pos(const motion_t *m, double t) {
  double rest = m->pre + m->rA * (1 - cos(2 * M_PI * m->rf * t / 1000.0 + m->rph)) / 2;
  double p = rest;
  if (m->t_press > -1e8 && t >= m->t_press) {
    double from = m->pre;
    if (t < m->t_press + m->td)
      p = from + (m->depth - from) * smooth((t - m->t_press) / m->td);
    else if (t < m->hold_end) {
      p = m->depth - m->hA * (1 - cos(2 * M_PI * m->hf * (t - m->t_press - m->td) / 1000.0 + m->hph)) / 2;
    } else {
      double top = m->depth - m->hA * (1 - cos(2 * M_PI * m->hf * (m->hold_end - m->t_press - m->td) / 1000.0 + m->hph)) / 2;
      double end = m->rest_after;
      p = top + (end - top) * smooth((t - m->hold_end) / m->tu);
      if (t >= m->hold_end + m->tu) p = end + (rest - m->pre);
    }
  }
  for (int i = 0; i < (int)m->nb; i++) {
    double x = t - m->bt[i];
    if (x <= 0 || x >= m->bdn[i] + m->bup[i]) continue;
    p += x < m->bdn[i] ? m->bd[i] * smooth(x / m->bdn[i]) : m->bd[i] * (1 - smooth((x - m->bdn[i]) / m->bup[i]));
  }
  if (p < 0) p = 0;
  if (p > 255) p = 255;
  return p;
}

/* travel units -> ADC counts above rest, through the inverse of the LUT */
static double lut_inv[257];
static void build_lut_inv(void) {
  for (int d = 0; d <= 256; d++) {
    int i = 0;
    while (i < LUT_N - 1 && distance_lut[i] < d) i++;
    lut_inv[d] = i;
  }
}
static double counts_of(double d) {
  if (d <= 0) return 0;
  if (d >= 255) return SPAN + 3;
  int a = (int)d;
  double f = d - a;
  double idx = lut_inv[a] + (lut_inv[a + 1] - lut_inv[a]) * f;
  return idx * SPAN / (LUT_N - 1);
}
static uint8_t adc_to_distance(uint16_t adc, uint16_t rest, uint16_t bottom) {
  if (adc <= rest || rest >= bottom) return 0;
  if (adc >= bottom) return 255;
  uint32_t n = (uint32_t)(adc - rest) * (uint32_t)(LUT_N - 1) / (uint32_t)(bottom - rest);
  return distance_lut[n];
}

/* ---------- the firmware for one key (matrix.c, Soul AT32 vendor) ---------- */
#define SPIKE_DELTA 16
#define EMA_EXP 3
#define FAST_DELTA 64
#define RT_GUARD 5
enum { DIR_INACTIVE, DIR_DOWN, DIR_UP };
typedef struct {
  uint16_t filtered; int8_t frac; uint16_t p1, p2;
  intent_state_t st;
  soul_rebound_t reb;
  uint8_t key_dir, extremum; uint32_t rt_down_us; uint16_t rt_ext_adc;
  bool pressed;
  uint8_t fw_dist; /* travel the firmware sees, before dead zones (noise floor applied) */
} fwkey_t;

static uint16_t rest_adc, bottom_adc;

static void fw_seed(fwkey_t *k, uint16_t raw) {
  memset(k, 0, sizeof *k);
  k->filtered = raw; k->p1 = k->p2 = raw;
}
static uint16_t spike_gate(fwkey_t *k, uint16_t raw) {
  int32_t p1 = k->p1, p2 = k->p2;
  k->p2 = (uint16_t)p1; k->p1 = raw;
  int32_t off = (int32_t)raw - (2 * p1 - p2);
  if (off <= SPIKE_DELTA && off >= -SPIKE_DELTA) return raw;
  int32_t lo = p1 < p2 ? p1 : p2, hi = p1 < p2 ? p2 : p1;
  return (uint16_t)((int32_t)raw < lo ? lo : (int32_t)raw > hi ? hi : raw);
}
static void ema(fwkey_t *k, uint16_t raw) {
  int32_t acc = (int32_t)k->filtered * 16 + k->frac;
  int32_t err = ((int32_t)raw << 4) - acc;
  uint32_t mag = (uint32_t)(err < 0 ? -err : err), step;
  if (mag >= (uint32_t)FAST_DELTA << 4) step = mag - (mag >> 2);
  else step = (mag + (1u << EMA_EXP) - 1) >> EMA_EXP;
  acc += err < 0 ? -(int32_t)step : (int32_t)step;
  if (acc < 0) acc = 0;
  uint16_t f = (uint16_t)((acc + 8) >> 4);
  k->filtered = f; k->frac = (int8_t)(acc - (int32_t)f * 16);
}

static key_print_t KP;
static bool kp_on = false;

/* One scan of one key: returns the logical state */
static bool fw_step(fwkey_t *k, int idx, const profile_t *pr, uint16_t raw_adc, uint32_t now) {
  ema(k, spike_gate(k, raw_adc));
  uint8_t dist = adc_to_distance(k->filtered, rest_adc, bottom_adc);
  const bool was = k->pressed;
  const uint8_t raw_distance = dist;
  uint8_t firm = pr->ap;
  soul_key_t lp_key; const soul_key_t *soul = &pr->soul;
  lp_learned_t lp_l = LP_LEARNED_DEFAULT;
  if (pr->lowest) { lp_effective(soul, &lp_l, pr->ap, &lp_key, &firm); soul = &lp_key; }
  if (kp_on && (soul->flags & SOUL_KEY_PRINT)) kp_feed(&KP, (uint8_t)idx, raw_distance, now);
  uint8_t d = soul_dead_zone(soul, dist);
  bool in_noise = k->filtered <= rest_adc + NFLOOR;
  if (in_noise) d = 0;
  k->fw_dist = in_noise ? 0 : raw_distance;
  const bool intent = soul_intent_on(soul);
  if (!intent) soul_speed_feed(&k->st.speed, raw_distance, now);
  if (intent) {
    k->st.adc = k->filtered;
    k->st.rt_guard = (uint8_t)(RT_GUARD > NFLOOR ? RT_GUARD : NFLOOR);
    k->st.echo_min = 0; /* A/D, W/S: Echo Guard and the shadow never act between them */
    k->pressed = intent_step_cfm(&k->st, soul, firm, pr->rt_down, pr->rt_up, pr->lowest || pr->continuous,
                                 d, raw_distance, now, false, pr->lowest ? lp_confirm_us(&lp_l) : INTENT_CONFIRM_US);
  } else if (pr->rt_down == 0) {
    uint8_t ap = pr->ap, hyst = (uint8_t)(6 < ap / 2 ? 6 : ap / 2);
    k->key_dir = DIR_INACTIVE;
    k->pressed = k->pressed && hyst ? d > ap - hyst : d >= ap;
    if (!was) { if (d < soul_rebound_need(&k->reb, d, now)) k->pressed = false; }
    else if (!k->pressed) soul_rebound_arm(&k->reb, d, now);
  } else {
    const uint8_t ap = pr->ap;
    const bool at_reset = pr->continuous ? d == 0 : d < ap;
    const bool at_reset_down = at_reset && (pr->continuous || d + (6 < ap / 2 ? 6 : ap / 2) <= ap);
    const uint8_t rt_up = pr->rt_up == 0 ? pr->rt_down : pr->rt_up;
    const uint8_t need = k->key_dir == DIR_DOWN ? 0 : soul_rebound_need(&k->reb, d, now);
    const uint16_t adc = k->filtered;
    const uint8_t guard = (uint8_t)(RT_GUARD > NFLOOR ? RT_GUARD : NFLOOR);
    if (k->key_dir == DIR_DOWN ? adc > k->rt_ext_adc : adc < k->rt_ext_adc) k->rt_ext_adc = adc;
    const bool moved_up = (uint32_t)k->rt_ext_adc >= (uint32_t)adc + guard;
    const bool moved_down = (uint32_t)adc >= (uint32_t)k->rt_ext_adc + guard;
    switch (k->key_dir) {
    case DIR_INACTIVE:
      if (d >= ap && d > 0 && d >= need) {
        k->extremum = d; k->key_dir = DIR_DOWN; k->pressed = true; k->rt_ext_adc = adc; k->rt_down_us = now;
      } else k->pressed = false;
      break;
    case DIR_DOWN:
      if (at_reset_down) {
        k->extremum = d; k->key_dir = DIR_INACTIVE; k->pressed = false; soul_rebound_arm(&k->reb, d, now);
      } else if (soul_letgo(k->extremum, d, rt_up, k->st.speed.last, 0, now - k->rt_down_us >= SOUL_HOLD_US) && moved_up) {
        k->extremum = d; k->key_dir = DIR_UP; k->pressed = false; k->rt_ext_adc = adc; soul_rebound_arm(&k->reb, d, now);
      } else if (d > k->extremum) k->extremum = d;
      break;
    case DIR_UP:
      if (at_reset) { k->extremum = d; k->key_dir = DIR_INACTIVE; k->pressed = false; }
      else if (k->extremum + pr->rt_down <= d && d >= need && moved_down) {
        k->extremum = d; k->key_dir = DIR_DOWN; k->pressed = true; k->rt_ext_adc = adc; k->rt_down_us = now;
      } else if (d < k->extremum) k->extremum = d;
      break;
    }
  }
  if (kp_on && k->pressed != was)
    kp_logical(&KP, (uint8_t)idx, k->pressed, intent && soul_early_fire(&k->st), now);
  return k->pressed;
}

/* ---------- SOCD (Null Bind, advanced_keys.c) ---------- */
typedef struct { bool held[2], out[2]; int last; } socd_t;
static void socd_event(socd_t *s, int mode, int key, bool pressed) {
  s->held[key] = pressed;
  if (pressed) s->last = key;
  bool o0 = s->held[0], o1 = s->held[1];
  if (mode == 1 && o0 && o1) { o0 = s->last == 0; o1 = s->last == 1; }
  s->out[0] = o0; s->out[1] = o1;
}

/* ---------- one switch episode ---------- */
typedef struct {
  int ok;          /* 1 measured; 0 see flags */
  int prefire, chatter, refire, missed, stuck;
  double rel_lat, press_lat;           /* logical - finger start, ms */
  double rel_fw, press_fw;             /* firmware floor (0.1 mm on firmware travel) */
  double rel_phys, press_phys;         /* physics floor (0.1 mm on true travel) */
  double game, game_fw, game_phys;     /* "new direction only", ms after lift start */
  double gap_finger;                   /* new press start - old lift start */
} result_t;

static uint32_t clock_us = 1000;

/* What the event log (0xB4) keeps per stroke, captured while cap_on:
 * presses: deepest travel [3], fastest downward speed [5], start (0.1 mm
 * gate) to fire [6]; strokes that never fired: deepest, fastest. */
#define EV_GATE 6
typedef struct { double depth, speed, stf; } ev_t;
static ev_t evp[8192], evu[8192];
static int nevp, nevu;
static bool cap_on;

static void make_motion_rest(motion_t *m, const player_t *pl) {
  memset(m, 0, sizeof *m);
  m->t_press = -1e9;
  m->pre = U(pl->preload[0], pl->preload[1]);
  m->rA = U(pl->rtrem[0], pl->rtrem[1]); m->rf = U(8, 12); m->rph = U(0, 2 * M_PI);
}

static void run_episode(const player_t *pl, const profile_t *pr, uint64_t sd, int old_idx, int new_idx, result_t *r) {
  seed(sd);
  motion_t mo, mn;
  make_motion_rest(&mo, pl);
  make_motion_rest(&mn, pl);
  double hold = U(pl->hold[0], pl->hold[1]);
  mo.td = U(pl->td[0], pl->td[1]); mo.depth = U(pl->depth[0], pl->depth[1]);
  mo.t_press = -hold - mo.td; mo.hold_end = 0;
  mo.tu = U(pl->tu[0], pl->tu[1]) * mo.depth / 255.0 + 2; /* shallower lifts are shorter */
  mo.rest_after = U(pl->rest_after[0], pl->rest_after[1]);
  mo.hA = U(pl->trem[0], pl->trem[1]); mo.hf = U(8, 12); mo.hph = U(0, 2 * M_PI);
  double delta = U(pl->delta[0], pl->delta[1]);
  mn.td = U(pl->td[0], pl->td[1]); mn.depth = U(pl->depth[0], pl->depth[1]);
  mn.t_press = delta; mn.tu = 10; mn.rest_after = 0;
  mn.hA = U(pl->trem[0], pl->trem[1]); mn.hf = U(8, 12); mn.hph = U(0, 2 * M_PI);
  uint64_t noise_seed = rs;

  double t0 = mo.t_press - 150, t1 = (delta + mn.td > mo.tu ? delta + mn.td : mo.tu) + 160;
  /* the new key is let go before the episode ends, so Key Print sees whole strokes */
  mn.hold_end = t1 - 60;
  fwkey_t ko, kn;
  memset(r, 0, sizeof *r);
  r->gap_finger = delta;
  seed(noise_seed);
  uint16_t ro = (uint16_t)lround(REST_ADC + counts_of(motion_pos(&mo, t0)));
  uint16_t rn = (uint16_t)lround(REST_ADC + counts_of(motion_pos(&mn, t0)));
  fw_seed(&ko, ro); fw_seed(&kn, rn);
  socd_t sc = {{0}, {0}, 0};
  int mode = FORCE_SOCD ? 1 : pr->socd;
  bool o_on = false, n_on = false, o_fired = false;
  double t_rel = NAN, t_on = NAN, t_game = NAN;
  double o_fw_max = 0, n_fw_ref = -1, o_true_max = 0, n_true_ref = -1;
  double rel_fw = NAN, press_fw = NAN, rel_ph = NAN, press_ph = NAN;
  double t_gate = NAN, n_depth = 0, n_speed = 0;
  for (double t = t0; t < t1; t += DT / 1000.0) {
    clock_us += DT;
    double po = motion_pos(&mo, t), pn = motion_pos(&mn, t);
    double ao = REST_ADC + counts_of(po) + NOISE * gauss(), an = REST_ADC + counts_of(pn) + NOISE * gauss();
    bool o = fw_step(&ko, old_idx, pr, (uint16_t)lround(ao), clock_us);
    bool n = fw_step(&kn, new_idx, pr, (uint16_t)lround(an), clock_us);
    if (o != o_on) {
      socd_event(&sc, mode, 0, o);
      if (o) o_fired = true;
      if (!o && t < -2 && o_fired) r->chatter++;
      if (!o && t >= -2 && isnan(t_rel)) t_rel = t;
      if (o && !isnan(t_rel)) r->refire++; /* the old key fired again after its let-go */
      o_on = o;
    }
    if (n != n_on) {
      socd_event(&sc, mode, 1, n);
      if (n && t < delta) r->prefire++;
      if (n && t >= delta && t < t1 - 60 && isnan(t_on)) t_on = t;
      n_on = n;
    }
    if (isnan(t_game) && t >= delta && t < t1 - 60 && sc.out[1] && !sc.out[0] && o_fired) t_game = t;
    /* floors: the 0.1 mm rule on the firmware's travel and on the true travel */
    if (t > -20 && t <= 0) { if (ko.fw_dist > o_fw_max) o_fw_max = ko.fw_dist; if (po > o_true_max) o_true_max = po; }
    if (t > 0 && isnan(rel_fw) && ko.fw_dist <= o_fw_max - REF_UNITS) rel_fw = t;
    if (t > 0 && isnan(rel_ph) && po <= o_true_max - REF_UNITS) rel_ph = t;
    if (t <= delta) { n_fw_ref = n_fw_ref < 0 || kn.fw_dist > n_fw_ref ? kn.fw_dist : n_fw_ref; n_true_ref = pn; }
    if (t > delta && t < t1 - 60 && isnan(press_fw) && kn.fw_dist >= (n_fw_ref < 0 ? 0 : n_fw_ref) + REF_UNITS) press_fw = t;
    if (t > delta && t < t1 - 60 && isnan(press_ph) && pn >= n_true_ref + REF_UNITS) press_ph = t;
    /* the event log's view of the new key's press (start = the 0.1 mm gate;
     * a finger resting past the gate starts it at the press itself) */
    if (t >= delta - 20 && t < t1 - 60) {
      if (isnan(t_gate) && kn.fw_dist >= EV_GATE) t_gate = t < delta ? delta : t;
      if (!isnan(t_gate)) {
        if (kn.fw_dist > n_depth) n_depth = kn.fw_dist;
        if (kn.st.speed.last / 16.0 > n_speed) n_speed = kn.st.speed.last / 16.0;
      }
    }
  }
  if (!o_fired) { r->missed = 1; return; }
  if (isnan(t_rel)) { r->stuck = 1; return; }
  if (r->prefire || isnan(t_on)) { if (isnan(t_on) && !r->prefire) r->missed = 1; return; }
  if (isnan(t_game) || isnan(rel_fw) || isnan(press_fw) || isnan(rel_ph) || isnan(press_ph)) { r->stuck = 1; return; }
  r->ok = 1;
  if (cap_on && nevp < 8192 && !isnan(t_gate)) {
    evp[nevp].depth = n_depth; evp[nevp].speed = n_speed; evp[nevp].stf = t_on - t_gate; nevp++;
  }
  r->rel_lat = t_rel; r->press_lat = t_on - delta;
  r->rel_fw = rel_fw; r->press_fw = press_fw - delta;
  r->rel_phys = rel_ph; r->press_phys = press_ph - delta;
  r->game = t_game;
  if (mode == 1) { r->game_fw = press_fw; r->game_phys = press_ph; }
  else { r->game_fw = rel_fw > press_fw ? rel_fw : press_fw; r->game_phys = rel_ph > press_ph ? rel_ph : press_ph; }
}

/* ---------- rest runs: false fires of a key nobody means to press ---------- */
static int run_rest(const player_t *pl, const profile_t *pr, uint64_t sd, int idx, double secs) {
  seed(sd);
  motion_t m;
  make_motion_rest(&m, pl);
  double t = U(100, 900);
  while (m.nb < 60 && t < secs * 1000) {
    int i = (int)m.nb;
    if (urand() < 0.75) { /* a brush */
      m.bt[i] = t; m.bd[i] = U(pl->brush_d[0], pl->brush_d[1]); m.bdn[i] = U(2, 12); m.bup[i] = U(2, 10);
    } else { /* the finger settles deeper for a moment */
      m.bt[i] = t; m.bd[i] = U(0, pl->settle_d); m.bdn[i] = U(100, 400); m.bup[i] = U(100, 400);
    }
    m.nb++;
    t += -log(1 - urand() + 1e-12) * 1000.0 / (pl->brush_rate * 1.33);
  }
  fwkey_t k;
  fw_seed(&k, (uint16_t)lround(REST_ADC + counts_of(motion_pos(&m, 0))));
  int fires = 0; bool on = false, in_st = false, st_fired = false; double st_d = 0, st_v = 0;
  for (double x = 0; x < secs * 1000; x += DT / 1000.0) {
    clock_us += DT;
    double a = REST_ADC + counts_of(motion_pos(&m, x)) + NOISE * gauss();
    bool p = fw_step(&k, idx, pr, (uint16_t)lround(a), clock_us);
    if (p && !on) fires++;
    on = p;
    if (!in_st && k.fw_dist >= EV_GATE) { in_st = true; st_fired = false; st_d = 0; st_v = 0; }
    if (in_st) {
      if (k.fw_dist > st_d) st_d = k.fw_dist;
      if (k.st.speed.last / 16.0 > st_v) st_v = k.st.speed.last / 16.0;
      st_fired |= p;
      if (k.fw_dist < 3 && !p) {
        in_st = false;
        if (!st_fired && cap_on && nevu < 8192 && st_d >= 10) { evu[nevu].depth = st_d; evu[nevu].speed = st_v; evu[nevu].stf = 0; nevu++; }
      }
    }
  }
  return fires;
}

/* ---------- statistics ---------- */
typedef struct { double *v; int n, cap; } vec_t;
static void vpush(vec_t *v, double x) {
  if (v->n == v->cap) { v->cap = v->cap ? v->cap * 2 : 256; v->v = realloc(v->v, sizeof(double) * (size_t)v->cap); }
  v->v[v->n++] = x;
}
static int cmpd(const void *a, const void *b) { double x = *(const double *)a, y = *(const double *)b; return x < y ? -1 : x > y; }
static double pct(vec_t *v, double p) {
  if (!v->n) return NAN;
  qsort(v->v, (size_t)v->n, sizeof(double), cmpd);
  int i = (int)(p * (v->n - 1) + 0.5);
  return v->v[i];
}
static double frac_over(const vec_t *v, double x) {
  int c = 0;
  for (int i = 0; i < v->n; i++) c += v->v[i] > x;
  return v->n ? (double)c / v->n : NAN;
}

typedef struct {
  vec_t game, settings, firmware, fingers, rel, press, rel_set, press_set;
  int n, ok, prefire, chatter, refire, missed, stuck, rest_fires; double rest_secs;
} agg_t;
static void agg_free(agg_t *a) {
  vec_t *vs[] = {&a->game, &a->settings, &a->firmware, &a->fingers, &a->rel, &a->press, &a->rel_set, &a->press_set};
  for (int i = 0; i < 8; i++) free(vs[i]->v);
  memset(a, 0, sizeof *a);
}

/* key indexes: A 0, D 1, W 2, S 3 (pairs A/D, W/S) */
static const char *KEYN[4] = {"A", "D", "W", "S"};

static void run_profile(const player_t *pl, int pli, const profile_t *pr, agg_t *a, int epis, int rests) {
  memset(a, 0, sizeof *a);
  for (int e = 0; e < epis; e++) {
    int pair = e & 1, dir = (e >> 1) & 1;
    int oi = pair * 2 + dir, ni = pair * 2 + (dir ^ 1);
    result_t r;
    run_episode(pl, pr, (uint64_t)(pli * 1000003 + e + 1), oi, ni, &r);
    a->n++;
    a->prefire += r.prefire > 0; a->chatter += r.chatter; a->refire += r.refire; a->missed += r.missed; a->stuck += r.stuck;
    if (!r.ok) continue;
    a->ok++;
    vpush(&a->game, r.game);
    vpush(&a->settings, r.game - r.game_fw);
    vpush(&a->firmware, r.game_fw - r.game_phys);
    vpush(&a->fingers, r.game_phys);
    vpush(&a->rel, r.rel_lat); vpush(&a->press, r.press_lat);
    vpush(&a->rel_set, r.rel_lat - r.rel_fw); vpush(&a->press_set, r.press_lat - r.press_fw);
    if (CSV)
      printf("csv,%s,%s,%s->%s,%.2f,%.2f,%.2f,%.2f,%.2f,%.2f,%.2f,%.2f\n", pl->name, pr->name, KEYN[oi], KEYN[ni], r.gap_finger,
             r.game, r.game_fw, r.game_phys, r.rel_lat, r.rel_fw, r.press_lat, r.press_fw);
  }
  for (int i = 0; i < rests; i++) {
    a->rest_fires += run_rest(pl, pr, (uint64_t)(pli * 7919 + i + 99991), i & 3, 10.0);
    a->rest_secs += 10.0;
  }
}

static void print_agg(const char *label, agg_t *a) {
  printf("  %-26s game %5.1f/%5.1f | settings p50 %5.1f p90 %5.1f max %5.1f >5ms %3.0f%% | rel %4.1f/%4.1f set %4.1f/%4.1f | press %4.1f/%4.1f set %4.1f/%4.1f | fw %3.1f fingers %5.1f | ff/min %5.2f prefire %d chatter %d refire %d missed %d stuck %d\n",
         label, pct(&a->game, .5), pct(&a->game, .9), pct(&a->settings, .5), pct(&a->settings, .9), pct(&a->settings, 1), 100 * frac_over(&a->settings, 5.0),
         pct(&a->rel, .5), pct(&a->rel, .9), pct(&a->rel_set, .5), pct(&a->rel_set, .9),
         pct(&a->press, .5), pct(&a->press, .9), pct(&a->press_set, .5), pct(&a->press_set, .9),
         pct(&a->firmware, .5), pct(&a->fingers, .5),
         a->rest_secs ? a->rest_fires * 60.0 / a->rest_secs : 0, a->prefire, a->chatter, a->refire, a->missed, a->stuck);
}

/* ---------- Auto optimise (Key Print -> kp_suggest, as the app applies it) ---------- */
static void record_kp(const player_t *pl, int pli, const profile_t *pr) {
  kp_init(&KP);
  kp_start(&KP, clock_us);
  kp_set_pair(&KP, 0, 0, 1);
  kp_set_pair(&KP, 1, 2, 3);
  kp_on = true;
  cap_on = true; nevp = nevu = 0;
  agg_t a;
  run_profile(pl, pli + 50, pr, &a, 400, 16);
  agg_free(&a);
  kp_on = false; cap_on = false;
}

static void apply_suggestion(profile_t *out, const profile_t *base, const kp_suggestion_t *s) {
  *out = *base;
  out->ap = s->actuation; out->rt_down = s->rt_down; out->rt_up = s->rt_up;
  out->soul.it_speed = s->it_speed; out->soul.it_point = s->it_point; out->soul.it_lift = s->it_lift;
  out->soul.top_dz = s->top_dz; out->soul.bottom_dz = s->bottom_dz;
  out->soul.flags = (uint8_t)(SOUL_KEY_PRINT | ((s->flags & KP_SUGGEST_ULTRA_OK) ? SOUL_KEY_ULTRA : SOUL_KEY_INTENT));
  out->lowest = false;
}

/* kp_suggest as it was before round 5 (Soul HE 2.19 and earlier), kept here
 * so the bench shows Auto optimise before and after the fix: Intent speed =
 * half the average press (2..60), let-go = the press RT (x3/4 for quick
 * lifts), top dead zone just under the intent point. */
static bool kp_suggest_219(const key_print_t *kp, uint8_t key, kp_suggestion_t *out) {
#define CL(x, lo, hi) ((x) < (lo) ? (lo) : ((x) > (hi) ? (hi) : (x)))
  memset(out, 0, sizeof *out);
  out->actuation = 73; out->rt_down = out->rt_up = 11; out->it_speed = 6; out->it_point = 8; out->it_lift = 8;
  if (kp->keys[key].strokes < KP_MIN_STROKES) return false;
  kp_summary_t s;
  kp_summary(kp, key, &s);
  const int32_t floor_ = s.rest_wobble + 11, ceil_ = s.depth / 3;
  out->actuation = (uint8_t)CL(floor_ > ceil_ ? floor_ : (floor_ + ceil_) / 2, 8, 200);
  int32_t rt = s.depth / 8;
  if (rt < s.rest_wobble + 2) rt = s.rest_wobble + 2;
  if (rt < s.depth_sd / 2) rt = s.depth_sd / 2;
  out->rt_down = (uint8_t)CL(rt, 4, 36);
  out->rt_up = out->rt_down;
  if (s.up_speed > s.down_speed) out->rt_up = (uint8_t)CL(rt * 3 / 4, 4, 36);
  out->it_speed = (uint8_t)CL(s.down_speed / 2, 2, 60);
  out->it_point = (uint8_t)CL(s.rest_wobble + 6, 6, 40);
  out->it_lift = out->rt_up;
  const kp_key_t *k = &kp->keys[key];
  const bool noisy = k->intent_fires >= 5 && k->shallow_fires * 5u > k->intent_fires;
  if (noisy) {
    out->it_speed = (uint8_t)CL(out->it_speed * 3 / 2 + 1, 2, 60);
    out->it_point = (uint8_t)CL(out->it_point + 4, 6, 40);
    out->flags |= KP_SUGGEST_INTENT_STRICTER;
  }
  if (!noisy && s.rest_wobble + 2 <= SOUL_ULTRA_POINT) out->flags |= KP_SUGGEST_ULTRA_OK;
  int32_t top = s.rest_wobble + 1;
  if (out->flags & KP_SUGGEST_ULTRA_OK && top > SOUL_ULTRA_POINT - 1) top = SOUL_ULTRA_POINT - 1;
  if (top >= out->it_point) top = out->it_point - 1;
  out->top_dz = (uint8_t)CL(top, 0, 30);
  if (s.depth >= 235) out->bottom_dz = (uint8_t)CL(255 - s.depth + 1, 2, 6);
  return true;
#undef CL
}

/* ---------- the feature: what each setting costs, from Key Print alone ---------- */
/* Minimum-jerk stroke of depth D (units) whose peak speed is v (units/ms):
 * time to cover the first x units. Key Print's peak speed is over 1.5 ms, a
 * little under the true peak: close enough for ms-level advice. */
static double t_cover(double x, double D, double v) {
  if (D < 1) D = 1;
  if (v < 0.5) v = 0.5;
  if (x >= D) x = D - 0.01;
  double T = 1.875 * D / v;
  return T * ismooth(x / D);
}
/* first time the stroke's speed reaches s (units/ms) */
static double t_speed(double s, double D, double v) {
  if (v < 0.5) v = 0.5;
  double T = 1.875 * D / v;
  for (double tau = 0; tau < 0.5; tau += 0.001) {
    double sp = D / T * 30 * tau * tau * (1 - tau) * (1 - tau);
    if (sp >= s) return tau * T;
  }
  return 0.5 * T;
}

typedef struct { double press, release; } cost_t;
/* predicted press / release time of a key's settings for a stroke of depth D,
 * press speed vd, lift speed vu (all from Key Print) */
static cost_t predict(const profile_t *p, double D, double vd, double vu) {
  cost_t c;
  uint8_t firm = p->ap; soul_key_t k = p->soul; lp_learned_t l = LP_LEARNED_DEFAULT;
  if (p->lowest) lp_effective(&p->soul, &l, p->ap, &k, &firm);
  double floor_ = NFLOOR * 1.4; /* the noise floor, in travel units near the top */
  double thr_firm = firm > k.top_dz ? firm : k.top_dz + 1;
  if (thr_firm < floor_) thr_firm = floor_;
  double tf = t_cover(thr_firm, D, vd);
  c.press = tf;
  if (soul_intent_on(&k)) {
    double pt = soul_intent_point(&k);
    if (pt <= k.top_dz) pt = k.top_dz + 1;
    if (pt < floor_) pt = floor_;
    double sp = k.it_speed ? k.it_speed : 1;
    if (p->lowest) sp = lp_speed_limit(&l);
    if (vd * 0.9 > sp) { /* fast enough: the early point, once the speed is confirmed */
      double cf = (p->lowest ? lp_confirm_us(&l) : INTENT_CONFIRM_US) / 1000.0;
      double te = t_speed(sp, D, vd) + 0.75 + cf; /* half the 1.5 ms speed span, then confirm */
      double tp = t_cover(pt, D, vd);
      double ti = te > tp ? te : tp;
      if (ti < c.press) c.press = ti;
    }
  }
  /* release, after a hold (>150 ms: the hold guard) */
  double cap = D > 255 - SOUL_HOLD_BOTTOM ? D - (255 - SOUL_HOLD_BOTTOM) : 0;
  if (p->rt_down) {
    double up = (p->rt_up ? p->rt_up : p->rt_down) + 1;
    double need = cap + up;
    double t_need = t_cover(need, D, vu);
    double t_hold = t_speed(6, D, vu) + 0.75;
    double t_lift = t_cover(cap + SOUL_HOLD_LIFT, D, vu);
    double th = t_hold < t_lift ? t_hold : t_lift;
    c.release = t_need > th ? t_need : th;
    if (!p->continuous && !p->lowest) { /* also lets go back above the point it fired at */
      double fired_at = soul_intent_on(&k) && vd * 0.9 > k.it_speed ? soul_intent_point(&k) : firm;
      double tr = t_cover(D - fired_at + 6, D, vu);
      if (tr < c.release) c.release = tr;
    }
  } else if (soul_intent_on(&k)) {
    double sp = k.it_speed > 6 ? k.it_speed : 6;
    double t_need = t_cover(cap + k.it_lift, D, vu);
    double t_sp = t_speed(sp, D, vu) + 0.75;
    c.release = t_need > t_sp ? t_need : t_sp;
  } else {
    double hyst = 6 < firm / 2 ? 6 : firm / 2;
    double rise = D - (firm - hyst) + 1;
    c.release = rise <= 0 ? 0 : t_cover(rise, D, vu);
  }
  return c;
}

/* The advice for one key: the cheapest settings that stay clear of what
 * Key Print saw the resting finger and brushes do. Writes the advised
 * profile and prints the lines the app would show. */
static void advise(const profile_t *cur, int key, profile_t *out, FILE *f) {
  kp_summary_t s; kp_unfired_t u;
  kp_summary(&KP, (uint8_t)key, &s);
  kp_unfired(&KP, (uint8_t)key, &u);
  *out = *cur;
  if (s.strokes < KP_MIN_STROKES) { fprintf(f, "      %s: too few strokes\n", KEYN[key]); return; }
  double D = s.depth, vd = s.down_speed, vu = s.up_speed;
  double ref_p = t_cover(REF_UNITS, D, vd), ref_r = t_cover(REF_UNITS + (D > 245.5 ? D - 245.5 : 0), D, vu);
  cost_t now = predict(cur, D, vd, vu);
  /* safety: every point past the resting wobble and the deepest brush */
  double safe_firm = s.rest_wobble + 11;
  if (u.count >= 3 && u.deepest + 8 > safe_firm) safe_firm = u.deepest + 8;
  double safe_rt = s.rest_wobble + 2; if (safe_rt < 6) safe_rt = 6; if (safe_rt < s.depth_sd / 2) safe_rt = s.depth_sd / 2;
  /* candidates, one setting at a time, then all together */
  struct { const char *what; profile_t p; } cand[6];
  int nc = 0;
  profile_t p;
  if (!cur->lowest) {
    p = *cur;
    if (!cur->rt_down) { p.rt_down = (uint8_t)lround(safe_rt); p.rt_up = p.rt_down; }
    else if ((cur->rt_up ? cur->rt_up : cur->rt_down) > safe_rt) p.rt_up = (uint8_t)lround(safe_rt);
    if (memcmp(&p, cur, sizeof p)) { cand[nc].what = "Rapid Trigger let-go"; cand[nc++].p = p; }
  }
  p = *cur;
  if (!soul_intent_on(&cur->soul) && !cur->lowest) {
    p.soul.flags |= SOUL_KEY_INTENT;
    p.soul.it_speed = (uint8_t)(vd / 2 > 2 ? vd / 2 : 2);
    p.soul.it_point = (uint8_t)(s.rest_wobble + 6 > 6 ? s.rest_wobble + 6 : 6);
    p.soul.it_lift = 8;
    cand[nc].what = "Intent Trigger (fast presses fire early)"; cand[nc++].p = p;
  }
  p = *cur;
  if (p.ap > safe_firm + 3) { p.ap = (uint8_t)lround(safe_firm); cand[nc].what = "actuation point"; cand[nc++].p = p; }
  p = *cur;
  if (soul_intent_on(&cur->soul) && p.soul.top_dz >= soul_intent_point(&cur->soul)) { p.soul.top_dz = s.rest_wobble + 1; cand[nc].what = "top dead zone"; cand[nc++].p = p; }
  /* all together */
  profile_t all = *cur;
  for (int i = 0; i < nc; i++) {
    if (cand[i].p.rt_down != cur->rt_down || cand[i].p.rt_up != cur->rt_up) { all.rt_down = cand[i].p.rt_down; all.rt_up = cand[i].p.rt_up; }
    if (cand[i].p.soul.flags != cur->soul.flags) { all.soul.flags = cand[i].p.soul.flags; all.soul.it_speed = cand[i].p.soul.it_speed; all.soul.it_point = cand[i].p.soul.it_point; all.soul.it_lift = cand[i].p.soul.it_lift; }
    if (cand[i].p.ap != cur->ap) all.ap = cand[i].p.ap;
    if (cand[i].p.soul.top_dz != cur->soul.top_dz) all.soul.top_dz = cand[i].p.soul.top_dz;
  }
  cost_t best = predict(&all, D, vd, vu);
  fprintf(f, "      %s: depth %.2f mm, press %.0f mm/s, lift %.0f mm/s, rest wobble %.2f mm, deepest brush %.2f mm | settings cost now: press %.1f ms, let-go %.1f ms\n",
          KEYN[key], MM(D), vd * 4.0 / 255 * 1000, vu * 4.0 / 255 * 1000, MM(s.rest_wobble), MM(u.deepest),
          now.press - ref_p, now.release - ref_r);
  for (int i = 0; i < nc; i++) {
    cost_t c = predict(&cand[i].p, D, vd, vu);
    double sp = now.press - c.press, sr = now.release - c.release;
    if (sp < 0.3 && sr < 0.3) continue;
    fprintf(f, "        - %-40s saves press %.1f ms, let-go %.1f ms\n", cand[i].what, sp, sr);
  }
  if (now.press - best.press < 1.0 && now.release - best.release < 1.0) {
    fprintf(f, "        = nothing worth 1 ms: keep your settings\n");
    *out = *cur;
  } else {
    *out = all;
    fprintf(f, "        => advised: actuation %.2f mm, RT %.2f / %.2f mm, Intent %s (point %.2f mm, speed %u), top dz %.2f mm: predicted press -%.1f ms, let-go -%.1f ms\n",
            MM(all.ap), MM(all.rt_down), MM(all.rt_up ? all.rt_up : all.rt_down), soul_intent_on(&all.soul) ? "on" : "off",
            MM(soul_intent_point(&all.soul)), all.soul.it_speed, MM(all.soul.top_dz), now.press - best.press, now.release - best.release);
  }
}

/* ---------- the feature, v2: from the event log's per-stroke records ----------
 * The board's event log (0xB4) already keeps, for every stroke, how deep it
 * went, its fastest downward speed and the time from the 0.1 mm gate to the
 * fire; and for strokes that never fired, how deep and how fast. The app
 * reads it while you play. For the CURRENT settings the measured
 * start-to-fire is the truth; for a candidate setting the advisor adds the
 * model's difference (minimum-jerk stroke of that depth and peak speed) to
 * the measured time, so model errors mostly cancel. A candidate is only
 * offered if no stroke that never fired would have fired with it, it keeps
 * clear of Key Print's rest wobble, and no press that fires now would be
 * dropped. Release side: Key Print's average depth and lift speed. */
static double press_model(const profile_t *p, double D, double v) {
  uint8_t firm = p->ap; soul_key_t k = p->soul; lp_learned_t l = LP_LEARNED_DEFAULT;
  if (p->lowest) lp_effective(&p->soul, &l, p->ap, &k, &firm);
  double nf = NFLOOR * 1.4, g = t_cover(EV_GATE, D, v);
  double xf = firm; if (xf <= k.top_dz) xf = k.top_dz + 1; if (xf < nf) xf = nf;
  double best = D >= xf + 1 ? t_cover(xf, D, v) - g : INFINITY;
  if (soul_intent_on(&k)) {
    double pt = soul_intent_point(&k); if (pt <= k.top_dz) pt = k.top_dz + 1; if (pt < nf) pt = nf;
    double sp = p->lowest ? lp_speed_limit(&l) : (k.it_speed ? k.it_speed : 1);
    double cf = (p->lowest ? lp_confirm_us(&l) : INTENT_CONFIRM_US) / 1000.0;
    if (v >= sp * 1.05 && D >= pt + 1) {
      double te = t_speed(sp, D, v) + 0.75 + cf - g, tp = t_cover(pt, D, v) - g;
      double ti = te > tp ? te : tp;
      if (ti < best) best = ti;
    }
  }
  return best < 0 ? 0 : best;
}
/* would this never-fired stroke fire with these settings? (with margins) */
static bool brush_fires(const profile_t *p, double D, double v) {
  uint8_t firm = p->ap; soul_key_t k = p->soul; lp_learned_t l = LP_LEARNED_DEFAULT;
  if (p->lowest) lp_effective(&p->soul, &l, p->ap, &k, &firm);
  if (D + 4 >= firm && D > k.top_dz) return true;
  if (soul_intent_on(&k)) {
    double sp = p->lowest ? lp_speed_limit(&l) : (k.it_speed ? k.it_speed : 1);
    if (v >= sp * 0.8 && D + 3 >= soul_intent_point(&k) && D > k.top_dz) return true;
  }
  return false;
}
static bool brush_clear(const profile_t *c, const profile_t *cur) {
  double dmax = 0, vmax = 0;
  bool intent = soul_intent_on(&c->soul);
  double pt = intent ? soul_intent_point(&c->soul) : 255;
  for (int i = 0; i < nevu; i++) {
    if (evu[i].depth > dmax) dmax = evu[i].depth;
    if (evu[i].depth + 3 >= pt && evu[i].speed > vmax) vmax = evu[i].speed;
  }
  if (c->ap < cur->ap && c->ap < dmax + 6) return false;
  if (intent && vmax > 0 && c->soul.it_speed < 1.25 * vmax &&
      (c->soul.it_speed < cur->soul.it_speed || pt < soul_intent_point(&cur->soul) || !soul_intent_on(&cur->soul)))
    return false;
  return true;
}
static int cmpd2(const void *a, const void *b) { double x = *(const double *)a, y = *(const double *)b; return x < y ? -1 : x > y; }
typedef struct { double p50, p90, rel; int dropped, brushes; } score_t;
static score_t score(const profile_t *cand, const profile_t *cur, double D, double vu) {
  static double tmp[8192];
  score_t sc = {0, 0, 0, 0, 0};
  int n = 0;
  for (int i = 0; i < nevp; i++) {
    double mc = press_model(cur, evp[i].depth, evp[i].speed), mn = press_model(cand, evp[i].depth, evp[i].speed);
    if (isinf(mn)) { sc.dropped++; continue; }
    double est = isinf(mc) ? mn : evp[i].stf + (mn - mc);
    tmp[n++] = est < 0 ? 0 : est;
  }
  qsort(tmp, (size_t)n, sizeof(double), cmpd2);
  sc.p50 = n ? tmp[n / 2] : NAN; sc.p90 = n ? tmp[(int)(n * 0.9)] : NAN;
  for (int i = 0; i < nevu; i++) sc.brushes += brush_fires(cand, evu[i].depth, evu[i].speed);
  sc.rel = predict(cand, D, 1, vu).release;
  return sc;
}

/* FIXTURE=path: every advise2 call is also written to `path` as one JSON
 * line (its inputs at the event log's resolution, and what it decided), for
 * the app's port (app/settingscost.mjs, app/tests/settingscost_check.mjs).
 * With FIXTURE set the per-stroke records are first rounded to what the
 * event log keeps (depth and speed whole units, start-to-fire 0.1 ms, at
 * most 25.5 ms), so that run's advice is the app's, not the table's. */
static FILE *FIX;
static const char *fix_player = "", *fix_start = "";
static void fix_quantize(void) {
  for (int i = 0; i < nevp; i++) {
    evp[i].depth = lround(evp[i].depth); evp[i].speed = floor(evp[i].speed);
    double t = lround(evp[i].stf * 10) / 10.0; evp[i].stf = t > 25.5 ? 25.5 : t < 0 ? 0 : t;
  }
  for (int i = 0; i < nevu; i++) { evu[i].depth = lround(evu[i].depth); evu[i].speed = floor(evu[i].speed); }
}
static void fix_profile(const char *name, const profile_t *p) {
  fprintf(FIX, "\"%s\":{\"ap\":%u,\"rt_down\":%u,\"rt_up\":%u,\"continuous\":%d,\"flags\":%u,\"it_speed\":%u,\"it_point\":%u,\"it_lift\":%u,\"top_dz\":%u,\"bottom_dz\":%u,\"lowest\":%d}",
          name, p->ap, p->rt_down, p->rt_up, p->continuous, p->soul.flags, p->soul.it_speed, p->soul.it_point, p->soul.it_lift,
          p->soul.top_dz, p->soul.bottom_dz, p->lowest);
}
static void fix_score(const char *name, const score_t *x) {
  fprintf(FIX, "\"%s\":{\"p50\":%.9g,\"p90\":%.9g,\"rel\":%.9g,\"dropped\":%d,\"brushes\":%d}", name, x->p50, x->p90, x->rel, x->dropped, x->brushes);
}
static void fix_inputs(const profile_t *cur, const kp_summary_t *s, const kp_pair_t *pp) {
  fprintf(FIX, "{\"player\":\"%s\",\"start\":\"%s\",", fix_player, fix_start);
  fix_profile("cur", cur);
  fprintf(FIX, ",\"kp\":{\"strokes\":%u,\"depth\":%u,\"depth_sd\":%u,\"down_speed\":%u,\"up_speed\":%u,\"rest_wobble\":%u},\"pair\":{\"changes\":%u,\"overlaps\":%u},\"evp\":[",
          s->strokes, s->depth, s->depth_sd, s->down_speed, s->up_speed, s->rest_wobble, pp->changes, pp->overlaps);
  for (int i = 0; i < nevp; i++) fprintf(FIX, "%s[%g,%g,%g]", i ? "," : "", evp[i].depth, evp[i].speed, evp[i].stf);
  fprintf(FIX, "],\"evu\":[");
  for (int i = 0; i < nevu; i++) fprintf(FIX, "%s[%g,%g]", i ? "," : "", evu[i].depth, evu[i].speed);
  fprintf(FIX, "]");
}

static void advise2(const profile_t *cur, int key, profile_t *out, FILE *f) {
  kp_summary_t s;
  kp_summary(&KP, (uint8_t)key, &s);
  *out = *cur;
  const kp_pair_t *pp = &KP.pairs[0];
  if (FIX) { fix_quantize(); fix_inputs(cur, &s, pp); }
  if (cur->lowest) { fprintf(f, "      Lowest point mode learns its own points: no advice\n"); if (FIX) fprintf(FIX, ",\"status\":\"lowest\"}\n"); return; }
  if (s.strokes < KP_MIN_STROKES || nevp < 20) { fprintf(f, "      too little data\n"); if (FIX) fprintf(FIX, ",\"status\":\"little\"}\n"); return; }
  double fov = pp->changes ? (double)pp->overlaps / pp->changes : 0.5;
  double D = s.depth, vu = s.up_speed;
  score_t now = score(cur, cur, D, vu);
  double rel_floor = t_cover(REF_UNITS + (D > 245.5 ? D - 245.5 : 0), D, vu);
  /* the measured press times of the current settings */
  static double tmp[8192];
  for (int i = 0; i < nevp; i++) tmp[i] = evp[i].stf;
  qsort(tmp, (size_t)nevp, sizeof(double), cmpd2);
  fprintf(f, "      %d presses, %d strokes that never fired; overlaps on %.0f%% of switches. Now: press (0.1 mm -> fire) p50 %.1f p90 %.1f ms, let-go ~%.1f ms past 0.1 mm\n",
          nevp, nevu, 100 * fov, tmp[nevp / 2], tmp[(int)(nevp * 0.9)], now.rel - rel_floor);
  double safe_firm = s.rest_wobble + 11, safe_pt = s.rest_wobble + 6 > 8 ? s.rest_wobble + 6 : 8;
  double min_rt = s.rest_wobble + 2; if (min_rt < 11) min_rt = 11; if (min_rt < s.depth_sd / 2) min_rt = s.depth_sd / 2;
  profile_t best = *cur; double best_obj = (1 - fov) * now.p50 + fov * now.rel + 0.25 * (now.p90 - now.p50);
  static const uint8_t speeds[] = {0, 2, 3, 4, 5, 6, 8, 10, 12};
  for (int fi = 0; fi < 40; fi++) {
    double firm = safe_firm + fi * 6; if (firm > cur->ap) break;
    for (int si = 0; si < (int)sizeof speeds; si++) {
      for (int pi = 0; pi < 3; pi++) {
        if (!speeds[si] && pi) continue;
        profile_t c = *cur;
        c.ap = (uint8_t)lround(firm);
        if (speeds[si]) {
          c.soul.flags = (uint8_t)((c.soul.flags & ~SOUL_KEY_ULTRA) | SOUL_KEY_INTENT);
          c.soul.it_speed = speeds[si]; c.soul.it_point = (uint8_t)lround(safe_pt + 4 * pi);
          if (c.soul.top_dz >= c.soul.it_point) c.soul.top_dz = (uint8_t)(c.soul.it_point - 1);
        } else c.soul.flags &= (uint8_t)~(SOUL_KEY_INTENT | SOUL_KEY_ULTRA);
        uint8_t up = cur->rt_down ? (cur->rt_up ? cur->rt_up : cur->rt_down) : 0;
        if (!cur->rt_down || up > min_rt) { c.rt_down = (uint8_t)(cur->rt_down && cur->rt_down < min_rt ? cur->rt_down : lround(min_rt)); c.rt_up = (uint8_t)lround(min_rt); }
        score_t sc = score(&c, cur, D, vu);
        if (sc.dropped > now.dropped || sc.brushes > now.brushes) continue;
        /* never under what a stroke that did not fire already reached:
         * the firm point 0.1 mm past the deepest of them, the early point
         * 1.25x faster than the fastest of them that got near it */
        if (!brush_clear(&c, cur)) continue;
        double obj = (1 - fov) * sc.p50 + fov * sc.rel + 0.25 * (sc.p90 - sc.p50);
        if (obj < best_obj - 0.05) { best_obj = obj; best = c; }
      }
    }
  }
  score_t b = score(&best, cur, D, vu);
  /* what each changed setting is worth on its own */
  struct { const char *what; profile_t p; } one[4]; int n1 = 0;
  profile_t q;
  q = *cur; q.ap = best.ap; if (q.ap != cur->ap) { one[n1].what = "actuation (firm) point"; one[n1++].p = q; }
  q = *cur; q.soul = best.soul; if (memcmp(&q.soul, &cur->soul, sizeof q.soul)) { one[n1].what = "Intent Trigger speed / point"; one[n1++].p = q; }
  q = *cur; q.rt_down = best.rt_down; q.rt_up = best.rt_up; if (q.rt_down != cur->rt_down || q.rt_up != cur->rt_up) { one[n1].what = "Rapid Trigger let-go"; one[n1++].p = q; }
  if (FIX) {
    fprintf(FIX, ",\"status\":\"ok\",\"fov\":%.9g,\"rel_floor\":%.9g,", fov, rel_floor);
    fix_score("now", &now); fprintf(FIX, ","); fix_profile("best", &best); fprintf(FIX, ","); fix_score("after", &b);
    fprintf(FIX, ",\"one\":[");
  }
  for (int i = 0; i < n1; i++) {
    score_t o = score(&one[i].p, cur, D, vu);
    fprintf(f, "        - %-30s costs you press p50 %.1f / p90 %.1f ms, let-go %.1f ms\n", one[i].what, now.p50 - o.p50, now.p90 - o.p90, now.rel - o.rel);
    if (FIX) { fprintf(FIX, "%s{\"what\":\"%s\",", i ? "," : "", one[i].what); fix_score("score", &o); fprintf(FIX, "}"); }
  }
  if (FIX) fprintf(FIX, "],\"nothing\":%d}\n", !memcmp(&best, cur, sizeof best));
  if (!memcmp(&best, cur, sizeof best)) { fprintf(f, "        = nothing safe saves anything: keep your settings\n"); return; }
  *out = best;
  fprintf(f, "        => advice: actuation %.2f mm, Intent %s (speed %u, point %.2f mm), RT %.2f / %.2f mm. Predicted press p50 %.1f -> %.1f, p90 %.1f -> %.1f ms, let-go %.1f -> %.1f ms; brushes that would fire %d -> %d of %d\n",
          MM(best.ap), soul_intent_on(&best.soul) ? "on" : "off", best.soul.it_speed, MM(soul_intent_point(&best.soul)),
          MM(best.rt_down), MM(best.rt_up ? best.rt_up : best.rt_down), now.p50, b.p50, now.p90, b.p90, now.rel - rel_floor, b.rel - rel_floor,
          now.brushes, b.brushes, nevu);
}

/* ---------- main ---------- */
int main(void) {
  const char *e;
  if ((e = getenv("DT"))) DT = (uint32_t)atoi(e);
  if ((e = getenv("NOISE"))) NOISE = atof(e);
  if ((e = getenv("NFLOOR"))) NFLOOR = atoi(e);
  if ((e = getenv("SPAN"))) SPAN = atof(e);
  if ((e = getenv("EPIS"))) EPIS = atoi(e);
  if ((e = getenv("REST"))) REST_RUNS = atoi(e);
  if ((e = getenv("SOCD"))) FORCE_SOCD = atoi(e);
  if ((e = getenv("ONLY"))) ONLY = atoi(e);
  if ((e = getenv("CSV"))) CSV = atoi(e);
  if ((e = getenv("QUICK"))) QUICK = atoi(e);
  if ((e = getenv("FIXTURE")) && !(FIX = fopen(e, "w"))) { perror(e); return 1; }
  build_lut_inv();
  rest_adc = (uint16_t)(REST_ADC - 1); /* rest = the low edge of the noise */
  bottom_adc = (uint16_t)(REST_ADC + SPAN);

  const uint8_t IP = SOUL_KEY_INTENT | SOUL_KEY_PRINT, P = SOUL_KEY_PRINT;
  profile_t base[] = {
      /* MAD Light out of the box: keyboard.json actuation 116, RT 11/11, Intent on */
      {"Soul default", 116, 11, 11, false, soul_flags(IP), false, 0},
      {"Lowest point", 116, 11, 11, false, soul_flags(IP), true, 0},
      /* Wooting-style pro: 0.4 mm actuation, 0.1 mm Continuous RT */
      {"Wooting 0.4/0.1 cont", 26, 6, 6, true, soul_flags(P), false, 0},
      /* Wooting's CS2 starter (0.7 mm, RT 0.5 mm, not Continuous) */
      {"Wooting starter 0.7/0.5", 45, 32, 32, false, soul_flags(P), false, 0},
      /* sloppy: 2.0 mm, no Rapid Trigger (a stock board) */
      {"High 2.0 mm no RT", 128, 0, 0, false, soul_flags(P), false, 0},
      /* high actuation with a big RT, Intent off */
      {"1.5 mm + RT 0.5", 96, 32, 32, false, soul_flags(P), false, 0},
  };
  const int NB = (int)(sizeof(base) / sizeof(base[0]));

  printf("strafe cost bench: dt=%u us noise sd=%.1f counts floor=%d counts span=%.0f counts, %d switches + %d x 10 s rest per player/profile%s\n",
         DT, NOISE, NFLOOR, SPAN, EPIS, REST_RUNS, FORCE_SOCD ? ", SOCD last forced" : "");
  printf("columns: game = 'new direction only' after the old key's lift starts p50/p90 (ms); settings share of 'new direction only' (ms); rel/press = logical latency from the finger starting to move p50/p90, set = its settings share p50/p90; fw = firmware share p50; fingers p50; ff/min = false fires per minute of a resting finger\n");
  for (int pi = 0; pi < NPLAYERS; pi++) {
    if (ONLY >= 0 && pi != ONLY) continue;
    const player_t *pl = &players[pi];
    printf("\n== player %s ==\n", pl->name);
    /* Auto optimise: Key Print recorded on Soul default, then kp_suggest.
     * "Auto optimise" is the core's kp_suggest now, as the app applies it
     * (KP_APPLY on the board; SOCD only when the player ticks the box, which
     * is off out of the box). "Auto optimise 2.19" is the old kp_suggest with
     * the SOCD the 2.19 app wrote from the pair's overlaps; "2.19 no SOCD" the
     * same without it, to tell the two apart. */
    record_kp(pl, pi, &base[0]);
    uint8_t socd = kp_pair_socd(&KP.pairs[0]);
    const char *socd_s = socd == KP_SOCD_LAST ? "last" : socd == KP_SOCD_DEEPER ? "deeper (run as last)" : socd == KP_SOCD_NONE ? "none" : "unknown";
    profile_t ao, ao_old, ao_old_ns;
    for (int v = 0; v < 2; v++) {
      kp_suggestion_t sg;
      if (v) kp_suggest(&KP, 1, &sg); else kp_suggest_219(&KP, 1, &sg);
      profile_t *dst = v ? &ao : &ao_old;
      apply_suggestion(dst, &base[0], &sg);
      dst->name = v ? "Auto optimise" : "Auto optimise 2.19";
      dst->socd = v ? 0 : socd == KP_SOCD_LAST || socd == KP_SOCD_DEEPER;
      printf("  %-18s wrote (D): act %.2f mm, RT %.2f/%.2f, %s point %.2f speed %u, top dz %.2f, bottom dz %.2f, SOCD %s\n",
             dst->name, MM(sg.actuation), MM(sg.rt_down), MM(sg.rt_up), (sg.flags & KP_SUGGEST_ULTRA_OK) ? "Ultra" : "Intent",
             MM(soul_intent_point(&dst->soul)), sg.it_speed, MM(sg.top_dz), MM(sg.bottom_dz),
             v ? "none (the box is off)" : socd_s);
    }
    ao_old_ns = ao_old; ao_old_ns.socd = 0; ao_old_ns.name = "Auto optimise 2.19 no SOCD";
    profile_t all[16]; int na = 0;
    for (int b = 0; b < NB; b++) all[na++] = base[b];
    all[na++] = ao_old;
    all[na++] = ao_old_ns;
    all[na++] = ao;
    for (int b = 0; b < na; b++) {
      agg_t a;
      run_profile(pl, pi, &all[b], &a, EPIS, REST_RUNS);
      print_agg(all[b].name, &a);
      agg_free(&a);
      /* one setting at a time back to "free": what each one costs */
      const profile_t *p = &all[b];
      struct { const char *what; profile_t q; } ko[6]; int nk = 0;
      profile_t q;
      q = *p; if (!q.lowest && (q.rt_down != 6 || q.rt_up != 6 || !q.continuous)) { q.rt_down = 6; q.rt_up = 6; q.continuous = true; ko[nk].what = "  RT -> 0.1 cont"; ko[nk++].q = q; }
      q = *p; if (!q.lowest && q.ap > 12) { q.ap = 12; ko[nk].what = "  actuation -> 0.19"; ko[nk++].q = q; }
      q = *p; if (!q.lowest && !soul_intent_on(&q.soul)) { q.soul.flags |= SOUL_KEY_INTENT; ko[nk].what = "  + Intent default"; ko[nk++].q = q; }
      q = *p; if (q.soul.top_dz) { q.soul.top_dz = 0; ko[nk].what = "  top dz -> 0"; ko[nk++].q = q; }
      q = *p; if (!q.socd && !FORCE_SOCD) { q.socd = 1; ko[nk].what = "  + SOCD last (not CS2)"; ko[nk++].q = q; }
      for (int k = 0; k < (QUICK ? 0 : nk); k++) {
        agg_t c;
        run_profile(pl, pi, &ko[k].q, &c, EPIS / 2, REST_RUNS / 2);
        print_agg(ko[k].what, &c);
        agg_free(&c);
      }
    }
    /* the feature on two starting points: Soul default and the sloppy profile */
    int starts[] = {0, 2, 3, 4, 5, NB, NB + 2};
    for (int si = 0; si < (QUICK ? 0 : 7); si++) {
      const profile_t *cur = &all[starts[si]];
      printf("  -- advice for %s (Key Print recorded on it) --\n", cur->name);
      fix_player = pl->name; fix_start = cur->name;
      record_kp(pl, pi, cur);
      profile_t adv;
      advise(cur, 1, &adv, stdout); /* v1, Key Print averages only (D) */
      advise2(cur, 1, &adv, stdout); /* v2, event log: applied to every movement key (the model is symmetric) */
      adv.name = "  advised";
      if (!memcmp(&adv, cur, sizeof adv)) continue;
      agg_t a0, a1;
      run_profile(pl, pi, cur, &a0, EPIS, REST_RUNS);
      run_profile(pl, pi, &adv, &a1, EPIS, REST_RUNS);
      print_agg("  before", &a0);
      print_agg("  after advice", &a1);
      agg_free(&a0); agg_free(&a1);
    }
  }
  if (FIX) fclose(FIX);
  return 0;
}
