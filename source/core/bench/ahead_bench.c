/* "Look ahead" benchmark (round 8, R3).
 *
 * The keyboard knows a key's place and speed and its own fixed delay. Can it
 * decide on where the key WILL be when the PC is told? One finger, one key,
 * every variant fed the same readings; the truth is known, so each press and
 * let-go is judged at the moment the PC learns of it (reading -> report ready
 * READY us -> next question of the PC, every 125 us).
 *
 * Finger, sensor curve, travel table: accuracy_bench.c (included). New here:
 *  - a key past its noise floor is read every LIVE us, all others every 223 us
 *    (the common-shift removal still works once a 223 us scan)
 *  - 1/f noise is a function of time, not of the number of readings
 *  - Rapid Trigger as matrix.c does it, with the real soul_letgo and
 *    soul_speed_feed
 * EVERYTHING HERE IS A MODEL. Noise and span as in accuracy_bench.c.
 *
 * Variants: a none; b look-ahead on all comparisons, deepest/highest point
 * included; c first press only, only while going down; d let-go and re-press
 * too, each only while moving that way (deepest/highest point from the real
 * travel); e, f = c, d only while the speed does not fall. S = speed from
 * soul_speed_feed (1.5 ms), F = from the filtered reading 0.2-0.4 ms ago.
 *
 * Env: MODE=ahead (default) or filter, LIVE (50), CFG=slow,fast,thr,shift of
 * the live key (matrix_filter2.h), AVG=readings averaged (1), READY (52), SD,
 * PINK, LED, SPAN, TRIALS (1000), DB=dead band of F, 1/16 counts (32),
 * CMP=us between two updates of the common shift (223), CMN=noise of the
 * median it goes by, x SD (0.15 = 60 keys, 0.56 = the 5 of one address),
 * CMG=how much of the way it goes (0.5; over 1: all of it if it is more than
 * that many counts, else 1/4).
 * RH=units (0, as matrix.c 2.14), see the variable; HOLDS=hold runs of 0.33 s
 * (MODE=filter); TAU=one look-ahead time only.
 * Build and run: make -C core bench-ahead
 */
#define main accuracy_main
#include "accuracy_bench.c"
#undef main
#include "../soul_core.h"

#define FRAME 223.0
#define DTG 4.0 /* the truth's grid, us */
#define NG 90000
static double LIVE = 50, READY = 52, POLL = 125, CMP = 223, CMN = 0.15, CMG = 0.5; static int AVG = 1, DB = 32;
static mf2_cfg_t cfgL, cfgR; static int calm_mul = 2;
static int RH; /* units a key let go must be back over its point before it can press there again */
static int nf_ = 7; /* the noise floor and Rapid Trigger guard this noise gives, counts */

/* ---------- truth ---------- */
static double G[NG]; static int ng;
static double at(double us) {
  const double x = us / DTG; const int i = (int)x;
  if (i < 0) return G[0];
  if (i >= ng - 1) return G[ng - 1];
  return G[i] + (G[i + 1] - G[i]) * (x - i);
}
/* moves: a list of pieces, each appended to the truth */
static double cur;
static void hold_for(double ms) { for (double t = 0; t < ms * 1000 && ng < NG; t += DTG) G[ng++] = cur; }
static void go_mj(double to, double v) { /* minimum jerk, top speed v mm/s */
  const double from = cur, T = leg_ms(to - from, v) * 1000;
  for (double t = 0; t < T && ng < NG; t += DTG) G[ng++] = from + (to - from) * mj(t / T);
  cur = to;
}
/* minimum jerk up to top speed, steady, then stopped evenly within `brake` ms (0 = dead) */
static void go_brake(double to, double v, double brake) {
  const double from = cur, dir = to > from ? 1 : -1, dist = fabs(to - from), a = v * brake / 2000;
  double x = 0, u = v / 3; /* gets going within the first part of the way */
  while (x < dist - a && ng < NG) { G[ng++] = from + dir * x; u += (v - u) * DTG / 1000; x += u * DTG * 1e-6; }
  const double x0 = x, left = dist - x0 > 0 ? dist - x0 : 0, bt = brake > 0 ? 2000 * left / u * 1000 : 0;
  for (double t = 0; t < bt && ng < NG; t += DTG) { const double q = t / bt; G[ng++] = from + dir * (x0 + left * (2 * q - q * q)); }
  cur = to;
}
static void go_slam(double D, double v, double b) { /* past the bottom: dead stop and a damped bounce */
  const double T = leg_ms(D - cur, v) * 1000, from = cur; double h = -1;
  for (double t = 0; h < 25000 && ng < NG; t += DTG) {
    const double p = from + (D - from) * mj(t / T);
    if (h < 0 && p >= TRAVEL) h = 0;
    if (h < 0) { G[ng++] = p; continue; }
    const double m = h / 1000; h += DTG;
    G[ng++] = TRAVEL - b * fabs(sin(2 * M_PI * 0.11 * m)) * exp(-m / 2.5);
  }
  cur = TRAVEL;
}
static void tremble(double amp) { /* the finger's own shaking, on all of it */
  const double f = U(8, 12), p1 = U(0, 6.28), f2 = U(20, 30), p2 = U(0, 6.28);
  for (int i = 0; i < ng; i++) {
    const double t = i * DTG * 1e-6;
    if (G[i] > 0.05 && G[i] < TRAVEL) G[i] += amp * (0.8 * sin(2 * M_PI * f * t + p1) + 0.2 * sin(2 * M_PI * f2 * t + p2));
    if (G[i] > TRAVEL) G[i] = TRAVEL;
  }
}

/* ---------- readings ---------- */
typedef struct { double pk[8], pt[8]; double led, next, cm; double frame; int32_t shift; } env_t;
static void env_start(env_t *e, double led_phase) {
  memset(e, 0, sizeof *e); for (int i = 0; i < 8; i++) { e->pk[i] = gauss(); e->pt[i] = U(0, 223 << i); }
  e->next = led_phase; e->frame = CMP;
}
static int32_t read16(env_t *e, double us, double p) { /* 1/16 counts, common shift off */
  while (us >= e->frame) { /* matrix_frame_end */
    const double was = e->cm; const double dev = e->led + CMN * SD * gauss() - e->cm;
    e->cm += dev * (CMG <= 1 ? CMG : fabs(dev) > CMG ? 1 : 0.25);
    e->shift = (int32_t)(fabs(e->cm - was) * 8); e->frame += CMP;
  }
  if (LED > 0 && us >= e->next) { e->led = U(-LED, LED); e->next = us + U(10000, 60000); }
  double s = 0;
  for (int i = 0; i < 8; i++) { if (us >= e->pt[i]) { e->pk[i] = gauss(); e->pt[i] = us + (223 << i); } s += e->pk[i]; }
  const double base = REST + counts_of(p) + PINK * SD * s / sqrt(8) + e->led;
  double r = 0;
  for (int k = 0; k < AVG; k++) r += floor(base + SD * gauss() + 0.5);
  return (int32_t)lround(r * 16 / AVG - e->cm * 16);
}

/* ---------- one Rapid Trigger / plain key, as matrix.c ---------- */
typedef struct { uint8_t dir, ext, var; bool on; uint16_t ea; double down_us; } key_t_;
typedef struct { int ap, rt; bool intent; } set_t; /* units; rt 0 = plain */
#define NS 8
static const double SAP[NS] = {0.1, 0.4, 1.0, 1.8, 0.4, 0.4, 0.4, 0.125}, SRT[NS] = {0, 0, 0, 0, 0.05, 0.10, 0.15, 0.10};
static uint8_t uap[NS], urt[NS];
static uint8_t lut_d(int32_t f) {
  const int32_t d = f - (int32_t)REST, sp = (int32_t)SPAN;
  return d <= 0 ? 0 : d >= sp ? 255 : distance_lut[(uint32_t)d * 1023u / (uint32_t)sp];
}
enum { A, B, C, D, E, F, P }; /* e, f: c, d with the steady-speed rule; p: no look-ahead, every distance `tau` units shorter */
typedef struct { int kind, src, tau; } var_t;
#define MAXV 60
static var_t V_[MAXV]; static int nv;

/* step a key: d, f real; dl, fl looked ahead; dirn = which way (0: no look-ahead) */
static void step(key_t_ *k, int s, int kind, uint8_t d, int32_t f, uint8_t dl, int32_t fl, int dirn, int32_t speed, int guard, double us) {
  const int ap = uap[s];
  uint8_t dn = d, up = d; int32_t fd = f, fu = f; /* compared going down, going up */
  const bool first = kind == C || kind == E;
  if (kind == B) { d = dn = up = dl; f = fd = fu = fl; }
  else if (kind == P) { dn = dl; up = (uint8_t)(d > dl - d ? 2 * d - dl : 0); }
  else if (kind != A) {
    if (dirn > 0 && (k->dir != 2 || !first)) { dn = dl; fd = fl; }
    if (dirn < 0 && !first) { up = dl; fu = fl; }
  }
  const int hy = ap / 2 < 6 ? ap / 2 : 6;
  /* a key pressed ahead of its point is not back over it while it goes down */
  const int here = kind == P ? d : dirn > 0 && kind != A && dn > d ? dn : up;
  if (!urt[s]) { k->on = k->on && hy ? here > ap - hy : dn >= ap; return; }
  if (k->dir == 1 ? f > k->ea : f < k->ea) k->ea = (uint16_t)f;
  const bool mu = k->ea >= fu + guard, md = fd >= k->ea + guard;
  switch (k->dir) {
  case 0: if (dn >= ap && (dirn >= 0 || kind == A || kind == B || first)) { k->ext = d; k->dir = 1; k->on = true; k->ea = (uint16_t)f; k->down_us = us; } break;
  case 1:
    if (here + hy <= ap) { k->ext = d; k->dir = 0; k->on = false; }
    else if (soul_letgo(k->ext, up, urt[s], speed, 0, us - k->down_us >= SOUL_HOLD_US) && mu) { k->ext = d; k->dir = 2; k->on = false; k->ea = (uint16_t)f; }
    else if (d > k->ext) k->ext = d;
    break;
  default:
    if ((dirn > 0 || kind == B ? here : d) + RH < ap) { k->ext = d; k->dir = 0; k->on = false; }
    else if (k->ext + urt[s] <= dn && md) { k->ext = d; k->dir = 1; k->on = true; k->ea = (uint16_t)f; k->down_us = us; }
    else if (d < k->ext) k->ext = d;
  }
}
/* Intent Trigger: the look-ahead may lift the travel only up to the point it
 * is compared with, never past it, so the deepest point stays real */
static bool step_intent(intent_state_t *st, const soul_key_t *sk, int kind, uint8_t d, int32_t f, uint8_t dl, int dirn, int guard, uint32_t us) {
  uint8_t x = d;
  if (kind != A && kind != P && dirn > 0 && dl > d && st->phase != INTENT_LIFTED) {
    const uint8_t pt = soul_intent_point(sk); const uint8_t lim = d < pt ? pt : 64;
    x = dl < lim ? dl : d > lim ? d : lim;
    if (st->phase == INTENT_DOWN && d >= pt) x = d;
  } else if (kind == B) x = dl;
  st->adc = (uint16_t)f; st->rt_guard = (uint8_t)guard;
  return intent_step_cfm(st, sk, 64, urt[7], urt[7], true, x, d, us, false, INTENT_CONFIRM_US);
}

/* ---------- scores ---------- */
typedef struct { acc_t dly[NS][3]; /* first press, let-go, re-press: us, to the PC */
  double early[NS][3], eum[NS][3], emax[NS][3], fals[NS][3], n[NS][3], dec_early[NS][3], sum_dec[NS][3]; } score_t;
static score_t *S; /* [class][variant] */
typedef struct { double t; uint8_t what; } ev_t; /* what: 0 press, 1 let-go, 2 re-press */

/* Every change against the truth: did the finger do this by the time the PC
 * learned of it, does it within 2 ms (early), or never (false)? */
static void judge(score_t *q, int s, const ev_t *e, int ne, double phase) {
  double from = 0; const double ap = uap[s] * TRAVEL / 255, rt = urt[s] * TRAVEL / 255; bool good = true;
  for (int i = 0; i < ne; i++) {
    const int w = e[i].what;
    if (!good) { good = true; from = e[i].t; continue; } /* the other half of a false one */
    double pc = e[i].t + READY; pc = phase + ceil((pc - phase) / POLL) * POLL;
    double ext = w == 1 ? -1 : 99, best = 0, most = 0, t_true = -1; const double need = w ? rt : ap;
    /* (a let-go near the top, back over the actuation point, is right too) */
    for (double t = from; t <= pc + 2000; t += DTG) {
      const double p = at(t);
      if (w == 0) ext = 0; else if (w == 1 ? p > ext : p < ext) { ext = p; if (t_true < 0) best = 0; }
      const double m = w == 1 ? ext - p : p - ext;
      if (t <= pc && m > best) best = m;
      if (t_true < 0 && (m >= need - 1e-9 || (w == 1 && ext >= ap && p < ap))) t_true = t;
      if (m > most) most = m;
      if (t_true >= 0 && t > pc) break;
    }
    q->n[s][w]++;
    if (t_true < 0) { if (!w || most < need - 0.016) q->fals[s][w]++; good = false; }
    else {
      put(&q->dly[s][w], pc - t_true); q->sum_dec[s][w] += e[i].t - t_true;
      if (pc < t_true) { const double um = (need - best) * 1000; q->early[s][w]++; q->eum[s][w] += um; if (um > q->emax[s][w]) q->emax[s][w] = um; }
    }
    from = e[i].t;
    if (from < 0) from = 0;
  }
}

/* noise and overshoot of the filter itself (MODE=filter) */
static acc_t hn[3]; static acc_t over[3]; static double swing_lo, swing_hi;

static int only_s = -1; /* judge only this setting (stop-short runs aim at one) */
static void run(int cls, int filt_probe) {
  env_t e; env_start(&e, U(0, 40000));
  mf2_key_t mk; uint16_t fv; mf2_seed(&mk, &fv, (uint32_t)REST);
  const int sd10 = (int)lround(10 * SD * sqrt(1.0 / AVG + PINK * PINK));
  const int nf = nf_, guard = guard_of(nf_);
  const uint8_t calm0 = mf2_calm_noise((uint32_t)lround(10 * SD * sqrt(1 + PINK * PINK)), cfgR);
  const int cl = calm_mul * sd10 > cfgL.thr ? calm_mul * sd10 : cfgL.thr;
  static key_t_ K[MAXV][NS]; static intent_state_t I[MAXV]; static ev_t ev[MAXV][NS][64]; static int ne[MAXV][NS]; static bool rep[MAXV][NS];
  memset(K, 0, sizeof K); memset(I, 0, sizeof I); memset(ne, 0, sizeof ne); memset(rep, 0, sizeof rep);
  soul_speed_t sp = {0}; const soul_key_t sk = {.flags = SOUL_KEY_INTENT, .it_speed = 6, .it_point = uap[7], .it_lift = 8};
  const double phase = U(-POLL, 0), endt = (ng - 1) * DTG - 2500;
  double t = U(0, FRAME), slot = t, live_till = -1, ta = -1e9, tb = -1e9; int32_t aa = 0, ab_ = 0; int32_t vlast = 0;
  double deepest = 0, mostf = 0;
  while (t < endt) {
    const double p = at(t);
    const int32_t r = read16(&e, t, p); const bool lv = LIVE < FRAME && t < live_till;
    const mf2_cfg_t c = lv ? cfgL : cfgR;
    const int32_t calm_ = (lv ? cl : calm0) + e.shift;
    mf2_step(&mk, &fv, (uint32_t)(r < 0 ? 0 : r), calm_, fv <= REST + nf, c);
    const int32_t f = fv, acc = f * 16 + mk.frac;
    if (r > (REST + nf) * 16 || f > REST + nf) live_till = t + 5000;
    uint8_t d = lut_d(f); if (f <= REST + nf) d = 0;
    const int32_t speed = soul_speed_feed(&sp, lut_d(f), (uint32_t)t + 10000);
    /* F: against the reading 200-400 us ago */
    if (t - tb >= 195) { ta = tb; aa = ab_; tb = t; ab_ = acc; }
    const int32_t dt = (int32_t)(t - ta), dv = acc - aa;
    /* short speed in 1/16 counts per ms, for the steady rule: not under 7/8 of what it was 0.2 ms ago */
    const int32_t vnow = dt > 0 && dt < 3000 ? dv * 1000 / dt : 0; const int32_t vwas = vlast;
    if (tb == t) vlast = vnow;
    const bool steady = vnow > 0 ? vnow >= vwas - vwas / 8 : vnow <= vwas - vwas / 8;
    if (filt_probe >= 0) {
      const double mm = mm_of(acc / 16.0 - REST);
      if (filt_probe == 0 && t > 20000) { put(&hn[0], (mm - p) * 1000); if (mm < swing_lo) swing_lo = mm; if (mm > swing_hi) swing_hi = mm; }
      if (p > deepest) deepest = p;
      if (mm > mostf) mostf = mm;
    }
    for (int v = 0; v < nv; v++) {
      const var_t *w = &V_[v]; int32_t fl = f; uint8_t dl = d; int dirn = 0;
      if (w->kind == P) dl = (uint8_t)(d && d < 255 - w->tau ? d + w->tau : d);
      else if (w->kind != A && f > REST + nf) {
        if (w->src == 0) {
          int32_t l = speed * w->tau / 16000; l += d; dl = (uint8_t)(l < 0 ? 0 : l > 255 ? 255 : l);
          /* the guard's reading: moved in proportion */
          fl = (int32_t)lround(REST + counts_of(dl * TRAVEL / 255)); if (dl == d) fl = f;
        } else if (dt > 0 && dt < 1000 && abs(dv) >= DB) {
          fl = (acc + dv * w->tau / dt + 8) >> 4; dl = lut_d(fl);
        }
        dirn = dl > d || fl > f ? 1 : dl < d || fl < f ? -1 : 0;
        if ((w->kind == E || w->kind == F) && !steady) { dl = d; fl = f; dirn = 0; }
      }
      for (int s = 0; s < NS; s++) {
        if (only_s >= 0 && s != only_s) continue;
        key_t_ *k = &K[v][s]; const bool was = k->on;
        if (s == 7) k->on = step_intent(&I[v], &sk, w->kind, d, f, dl, dirn, guard, (uint32_t)t + 10000);
        else step(k, s, w->kind, d, f, dl, fl, dirn, speed, guard, t);
        if (k->on != was && ne[v][s] < 64) {
          ev[v][s][ne[v][s]++] = (ev_t){t, (uint8_t)(k->on ? (rep[v][s] ? 2 : 0) : 1)};
          rep[v][s] = s == 7 ? !k->on && I[v].phase == INTENT_LIFTED : !k->on && k->dir == 2;
        }
      }
    }
    /* the next reading: live, or this key's turn in the scan */
    while (slot <= t) slot += FRAME;
    double nx = slot;
    if (LIVE < FRAME && t < live_till) nx = t + LIVE + U(-4, 4);
    t = nx;
  }
  if (filt_probe > 0) put(&over[filt_probe], (mostf - deepest) * 1000);
  for (int v = 0; v < nv; v++)
    for (int s = 0; s < NS; s++) if (only_s < 0 || s == only_s) judge(&S[cls * MAXV + v], s, ev[v][s], ne[v][s], phase);
}

/* ---------- movements ---------- */
enum { SLOW, NORMAL, SLAM, SHORT_MJ, SHORT_BR, SHORT_DEAD, LIFT_MJ, LIFT_BR, HOVER, HOLDT, NC };
static const char *CN[NC] = {"slow", "normal", "slam", "stop short smooth", "stop short braked", "stop short dead", "part lift smooth", "part lift braked", "hover", "hold"};
static void movement(int c) {
  ng = 0; cur = 0; only_s = -1; hold_for(3 + U(0, 1));
  if (c <= SLAM) {
    const double lo[3] = {5, 40, 400}, hi[3] = {20, 200, 800}, v = U(lo[c], hi[c]), v2 = U(lo[c], hi[c]) * (c == 2 ? 0.6 : 1.3), v3 = U(lo[c], hi[c]);
    const double back = U(0.4, 1.6);
    if (c == SLAM) go_slam(U(4.3, 5.0), v, U(0.02, 0.10));
    else { double to = U(2.4, 4.3); go_mj(to > TRAVEL ? TRAVEL : to, v); }
    hold_for(U(10, 40)); const double bot = cur;
    go_mj(bot - back, v2); hold_for(U(0, 8)); go_mj(bot, v3); hold_for(8);
    go_mj(0, c == SLOW ? 40 : U(80, 300)); hold_for(5);
    tremble(0.004);
  } else if (c <= SHORT_DEAD) { /* stops 0.02-0.1 mm over the point and goes back */
    static const double G_[3] = {0.02, 0.05, 0.1}; const int s = (int)U(1, 4);
    only_s = s; const double to = uap[s] * TRAVEL / 255 - G_[(int)U(0, 3)], v = U(40, 300);
    if (c == SHORT_MJ) go_mj(to, v); else go_brake(to, v, c == SHORT_BR ? 1 : 0);
    hold_for(U(5, 20)); go_mj(0, 100); hold_for(5);
  } else if (c <= LIFT_BR) { /* held, a lift that is not quite Rapid Trigger's, down again; lifted, a dip that is not quite */
    static const double G_[3] = {0.02, 0.03, 0.04}; const int s = (int)U(4, 7); only_s = s;
    const double rt = urt[s] * TRAVEL / 255, m = rt - G_[(int)U(0, 3)], v = U(10, 80), dp = U(1.0, 3.8);
    go_mj(dp, 100); hold_for(U(10, 30));
    if (c == LIFT_MJ) go_mj(cur - m, v); else go_brake(cur - m, v, 1);
    hold_for(U(0, 6)); go_mj(dp, v); hold_for(8);
    go_mj(dp - 0.5, 100); hold_for(6);
    if (c == LIFT_MJ) go_mj(cur + m, v); else go_brake(cur + m, v, 1);
    hold_for(U(0, 6)); go_mj(0, 100); hold_for(5);
  } else if (c == HOVER) { /* resting 0.02-0.1 mm over the point, shaking by up to half of that */
    const int s = (int)U(1, 4); only_s = s; const double g = U(0.02, 0.1);
    go_mj(uap[s] * TRAVEL / 255 - g, 30); hold_for(200); tremble(g * U(0.2, 0.6)); cur = 0; hold_for(5);
  } else {
    const double dp = U(0.8, 3.0); go_mj(dp, 80); hold_for(300); tremble(U(0.003, 0.012));
  }
}

int main(void) {
  fit_lut();
  SD = env("SD", SD); PINK = env("PINK", PINK); LED = env("LED", LED); SPAN = env("SPAN", SPAN);
  LIVE = env("LIVE", LIVE); READY = env("READY", READY); RH = (int)env("RH", 0); CMP = env("CMP", CMP); CMN = env("CMN", CMN); CMG = env("CMG", CMG); AVG = (int)env("AVG", 1); DB = (int)env("DB", DB); calm_mul = (int)env("CM", 2);
  const int trials = (int)env("TRIALS", 1000); const char *mode = getenv("MODE"); const bool filter = mode && !strcmp(mode, "filter");
  cfgR = MF2_CFG(223); cfgL = cfgR;
  if (getenv("CFG")) { int a, b, c, d, e = cfgR.spike; if (sscanf(getenv("CFG"), "%d,%d,%d,%d,%d", &a, &b, &c, &d, &e) >= 4) cfgL = (mf2_cfg_t){(uint8_t)a, (uint8_t)b, (uint8_t)c, (uint8_t)d, (uint8_t)e}; }
  for (int s = 0; s < NS; s++) { uap[s] = (uint8_t)lround(SAP[s] * 255 / TRAVEL); urt[s] = (uint8_t)lround(SRT[s] * 255 / TRAVEL); }
  T_US = FRAME; cfg2 = cfgR; { double m = 0; for (int k = 0; k < NCAL; k++) { noise_floor_of(10, k); m += nf_cal[10][k] / NCAL; } nf_ = (int)lround(m < 32 ? m : 32); }
  V_[nv++] = (var_t){A, 0, 0};
  if (!filter) {
    static const int TA[4] = {60, 125, 200, 300}; const int one = (int)env("TAU", 0);
    for (int k = B; k <= F; k++) for (int src = 0; src < 2; src++) for (int j = 0; j < 4; j++) {
      if (src == 0 && k >= E) continue;
      if (one && TA[j] != one) continue;
      V_[nv++] = (var_t){k, src, TA[j]};
    }
    for (int u = 1; u <= 2; u++) V_[nv++] = (var_t){P, 1, u};
  }
  S = calloc((size_t)NC * MAXV, sizeof *S);
  if (filter) {
    swing_lo = 1e9; swing_hi = -1e9; rs = 88172645463325252ull;
    const int holds = (int)env("HOLDS", trials / 10);
    for (int i = 0; i < holds; i++) { ng = 0; cur = 1.0; only_s = -1; hold_for(350); for (int j = 0; j < 3000 / 4 * 1 && j < ng; j++) G[j] = 0; run(HOLDT, 0); }
    const double sec = holds * 0.33; score_t h = S[HOLDT * MAXV];
    acc_t ab2 = {0}; for (int i = 0; i < hn[0].n; i++) put(&ab2, fabs(hn[0].v[i] - mean(&hn[0])));
    printf("L%.0f floor%d avg%d %d,%d,%d,%d | hold1mm sd %.1f p99.9 %.0f swing %.0f um; false let-go/h .05 %.0f .10 %.0f |", LIVE, nf_, AVG, cfgL.slow, cfgL.fast, cfgL.thr, cfgL.shift,
           sdev(&hn[0]), pct(&ab2, 0.999), 1000 * (swing_hi - swing_lo), 3600 / sec * h.fals[4][1], 3600 / sec * h.fals[5][1]);
    rs = 1234567; memset(&S[0], 0, sizeof *S * MAXV * 3);
    for (int c = 0; c < 3; c++) for (int i = 0; i < trials; i++) { movement(c); run(c, 1 + (c == 2)); }
    for (int c = 0; c < 3; c++) {
      score_t *q = &S[c * MAXV]; printf(" %s", CN[c]);
#define DE(s, w) (q->sum_dec[s][w] / fmax(1, q->dly[s][w].n))
      printf(" act %.0f %.0f %.0f let %.0f %.0f re %.0f %.0f", DE(1, 0), DE(2, 0), DE(3, 0), DE(4, 1), DE(5, 1), DE(4, 2), DE(5, 2));
      printf(" fl %.1f/%.1f/%.1f |", 1000 * q->fals[4][1] / trials, 1000 * q->fals[5][1] / trials, 1000 * q->fals[6][1] / trials);
    }
    printf(" over n %.0f/%.0f s %.0f/%.0f um\n", mean(&over[1]), pct(&over[1], .99), mean(&over[2]), pct(&over[2], .99));
    return 0;
  }
  for (int c = 0; c < NC; c++) { rs = 1234567 + (uint64_t)c * 977; for (int i = 0; i < 20; i++) urand(); for (int i = 0; i < trials; i++) { movement(c); run(c, -1); } }
  printf("live %.0f us, filter %d,%d,%d,%d avg %d, sd %.1f led %.0f, ready %.0f\n", LIVE, cfgL.slow, cfgL.fast, cfgL.thr, cfgL.shift, AVG, SD, LED, READY);
  printf("us from the finger's crossing to the PC: mean/p99:early%%(most um early). N normal, S slam: press 0.1 0.4 1.0 1.8 mm, let-go 0.05 0.10, re-press 0.05 0.10, Intent 0.125 (against 0.125 mm)\n");
  printf("then false events per 1000 runs, first press/let-go/re-press, all settings together:"); for (int c = 0; c < NC; c++) printf(" %s,", CN[c]); printf("\n");
  static const char KN[] = "abcdefp";
  for (int v = 0; v < nv; v++) {
    const var_t *w = &V_[v];
    printf("%c%s%-3d", KN[w->kind], w->kind == A ? " " : w->src ? "F" : "S", w->tau);
    for (int c = NORMAL; c <= SLAM; c++) {
      printf(" %s", c == NORMAL ? "N" : "S");
      static const int LS[9][2] = {{0, 0}, {1, 0}, {2, 0}, {3, 0}, {4, 1}, {5, 1}, {4, 2}, {5, 2}, {7, 0}};
      for (int j = 0; j < 9; j++) {
        score_t *q = &S[c * MAXV + v]; const int s = LS[j][0], g = LS[j][1];
        printf(" %4.0f/%.0f:%.0f%%(%.0f)", mean(&q->dly[s][g]), pct(&q->dly[s][g], .99), 100 * q->early[s][g] / fmax(1, q->n[s][g]), q->emax[s][g]);
      }
    }
    printf(" slowP %.0f slowL %.0f |", mean(&S[SLOW * MAXV + v].dly[2][0]), mean(&S[SLOW * MAXV + v].dly[5][1]));
    for (int c = SLOW; c < NC; c++) {
      score_t *q = &S[c * MAXV + v]; double fp = 0, fl = 0, fr = 0;
      for (int s = 0; s < NS; s++) if (s != 7) { fp += q->fals[s][0]; fl += q->fals[s][1]; fr += q->fals[s][2]; }
      const double k = 1000.0 / trials; printf(" %.0f/%.0f/%.0f", fp * k, fl * k, fr * k);
    }
    printf("\n");
  }
  return 0;
}
