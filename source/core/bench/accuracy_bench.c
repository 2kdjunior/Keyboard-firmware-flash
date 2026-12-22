/* "Where the key actually is" benchmark (round 7, W4).
 *
 * One key: a finger moves it, a Hall sensor turns travel into ADC counts,
 * noise is added, the key is read once per scan, a filter runs and the
 * keyboard decides (actuation point, Rapid Trigger). Every filter sees the
 * SAME readings. The truth is known, so every error is measured against it.
 *
 * EVERYTHING HERE IS A MODEL. What is taken from the real MAD Light 60 HE:
 * the spread of its sensor inputs (finder report 2026-12-22: 2..7 counts
 * between the lowest and highest of 32 readings, so a standard deviation of
 * about 0.5 to 1.7 counts). Its travel span (700 counts) is an estimate.
 *
 *  finger  minimum-jerk strokes (Flash and Hogan 1985), top speeds 5-20
 *          (slow), 40-200 (normal), 400-800 mm/s (slam, past the bottom:
 *          stops dead with a small damped bounce)
 *  sensor  the inverse of the firmware's own travel curve (how wrong that
 *          curve is for a real switch: travel_curve.py)
 *  noise   white (SD) + 1/f (PINK x SD) + LED current steps that every key
 *          sees at once, taken off by a copy of matrix.c's MATRIX_COMMON_MODE
 *          (half way per scan, whole counts) + leftover of the address read
 *          before (LEAK counts, moving: a neighbour being pressed)
 *  ADC     12 bits, whole counts
 *
 * Times are ms after the finger's true position got there (< 0: before). The
 * "floor" column: actuation 0.1 mm as the firmware does it, behind the noise
 * floor it measured at plug-in (matrix.c MATRIX_NOISE_FLOOR).
 *
 * Env: SD=counts (1.2), PINK=share of SD (0.3), LED=counts per step (6),
 * LEAK=counts (0), SPAN (700), TRIALS (1500), HOURS (0.5), P1..P4 (constants
 * of the new filter: slow, fast, thr, shift), SCAN=us (one scan
 * rate only), ONLY=filter name, BRIEF=1 (one line per filter).
 * Build and run: make -C core bench-accuracy
 */
#include <math.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* distance_lut[] cut out of fw/include/distance.h by the Makefile */
#include "accuracy_lut.h"
#include "../../fw/include/matrix_filter2.h"

/* ---------- random ---------- */
static uint64_t rs = 88172645463325252ull;
static double urand(void) {
  rs ^= rs << 13; rs ^= rs >> 7; rs ^= rs << 17;
  return (double)(rs >> 11) / 9007199254740992.0;
}
static double U(double a, double b) { return a + (b - a) * urand(); }
static double gauss(void) {
  static double keep; static bool have;
  if (have) { have = false; return keep; }
  double u, v, s;
  do { u = 2 * urand() - 1; v = 2 * urand() - 1; s = u * u + v * v; } while (s >= 1 || s == 0);
  s = sqrt(-2 * log(s) / s);
  keep = v * s; have = true;
  return u * s;
}

/* ---------- sensor ---------- */
static double SPAN = 700, SD = 1.2, PINK = 0.3, LED = 6, LEAK = 0, REST = 1400;
#define TRAVEL 4.0
static double lut_a; /* the table is 255 log(1 + a x) / log(1 + 1023 a) */
static void fit_lut(void) {
  double best = 1e9;
  for (double a = 0.0005; a < 0.05; a *= 1.002) {
    double e = 0;
    for (int i = 0; i < 1024; i++) {
      const double d = 255 * log(1 + a * i) / log(1 + 1023 * a) - distance_lut[i];
      e += d * d;
    }
    if (e < best) { best = e; lut_a = a; }
  }
}
static double counts_of(double mm) { /* above rest */
  if (mm < 0) mm = 0;
  return (exp(mm / TRAVEL * log(1 + 1023 * lut_a)) - 1) / lut_a * SPAN / 1023;
}
static double mm_of(double counts) {
  if (counts < 0) counts = 0;
  return TRAVEL * log(1 + lut_a * counts * 1023 / SPAN) / log(1 + 1023 * lut_a);
}

/* ---------- noise of one key ---------- */
static uint32_t cm_moved; /* how far the shift taken off moved since the last scan, 1/16 counts */
typedef struct { double p[8]; double led, cm, was; double next_led, leak_ph; uint32_t n; } noise_t;
static double noise_step(noise_t *z, double t_ms) {
  double v = SD * gauss();
  if (PINK > 0) { /* Voss-McCartney: 8 octaves */
    z->n++;
    for (int i = 0; i < 8; i++)
      if (!(z->n & ((1u << i) - 1))) z->p[i] = gauss();
    double s = 0;
    for (int i = 0; i < 8; i++) s += z->p[i];
    v += PINK * SD * s / sqrt(8);
  }
  if (LED > 0) { /* the shift all keys share, and what is left after matrix.c takes it off */
    if (t_ms >= z->next_led) { z->led = U(-LED, LED); z->next_led = t_ms + U(10, 60); }
    v += z->led - floor(z->cm + 0.5);
    cm_moved = (uint32_t)(fabs(z->cm - z->was) * 16); z->was = z->cm;
    z->cm += (z->led + 0.15 * SD * gauss() - z->cm) / 2; /* median of ~60 keys: 1.25 sd / sqrt(60) */
  }
  if (LEAK > 0) v += LEAK * (0.5 + 0.5 * sin(2 * M_PI * t_ms / 90.0));
  return v;
}

/* ---------- filters: raw count in, filtered 1/16 counts out ---------- */
typedef struct {
  int32_t acc; int32_t p1, p2, p3, p4; /* integer filters */
  double x, v, dx; double win[16]; int wn, wi;   /* float filters */
  uint16_t f; mf2_key_t k; /* matrix_filter2.h */
} fs_t;
static double T_US; /* the scan now */
static double PAR[8];
static void seed_f(fs_t *s, int32_t raw) {
  memset(s, 0, sizeof *s);
  s->acc = raw * 16; s->p1 = s->p2 = s->p3 = s->p4 = raw; s->x = raw;
  mf2_seed(&s->k, &s->f, (uint32_t)raw);
}
static int32_t med3(int32_t a, int32_t b, int32_t c) {
  const int32_t lo = a < b ? a : b, hi = a < b ? b : a;
  return c < lo ? lo : c > hi ? hi : c;
}
/* matrix_spike_gate */
static int32_t gate_now(fs_t *s, int32_t raw) {
  const int32_t p1 = s->p1, p2 = s->p2, off = raw - (2 * p1 - p2);
  s->p2 = p1; s->p1 = raw;
  return off <= 16 && off >= -16 ? raw : med3(p1, p2, raw);
}
static void ema(fs_t *s, int32_t raw, int32_t fast, double alpha) {
  const int32_t err = raw * 16 - s->acc; const uint32_t mag = (uint32_t)abs(err);
  uint32_t step;
  if ((int32_t)mag >= fast * 16) step = mag - (mag >> 2);
  else step = (uint32_t)ceil(mag * alpha - 1e-9);
  s->acc += err < 0 ? -(int32_t)step : (int32_t)step;
}
static int32_t f_raw(fs_t *s, int32_t r) { (void)s; return r * 16; }
static int32_t f_now(fs_t *s, int32_t r) { ema(s, gate_now(s, r), 64, 0.125); return s->acc; }
/* 1/8 a scan at 2,389 scans/s, the same in time at every rate */
static int32_t f_time(fs_t *s, int32_t r) {
  ema(s, gate_now(s, r), 64, 1 - pow(0.875, T_US / 418.6)); return s->acc;
}
static int32_t f_half(fs_t *s, int32_t r) { ema(s, gate_now(s, r), 64, 0.5); return s->acc; }
static int32_t f_med3(fs_t *s, int32_t r) {
  const int32_t m = med3(s->p1, s->p2, r); s->p2 = s->p1; s->p1 = r; ema(s, m, 64, 0.125); return s->acc;
}
static int cmpi(const void *a, const void *b) { return *(const int32_t *)a - *(const int32_t *)b; }
static int32_t f_med5(fs_t *s, int32_t r) {
  int32_t w[5] = {r, s->p1, s->p2, s->p3, s->p4};
  s->p4 = s->p3; s->p3 = s->p2; s->p2 = s->p1; s->p1 = r;
  qsort(w, 5, sizeof *w, cmpi); ema(s, w[2], 64, 0.125); return s->acc;
}
/* tracking with speed (alpha-beta), fixed gains */
static int32_t ab(fs_t *s, int32_t r, double al, double be) {
  const double g = gate_now(s, r), p = s->x + s->v, e = g - p;
  s->x = p + al * e; s->v += be * e;
  return (int32_t)lround(s->x * 16);
}
static int32_t f_ab(fs_t *s, int32_t r) { return ab(s, r, 0.25, 0.035); }
/* steady-state Kalman, constant speed model: gains from the tracking index
 * (Kalata 1984), finger acceleration KQ counts/ms^2, noise 1.2 counts */
static int32_t f_kal(fs_t *s, int32_t r) {
  const double T = T_US / 1000, q = PAR[0] > 0 ? PAR[0] : 1.5, L = q * T * T / (SD > 0.3 ? SD : 0.3);
  const double rr = (4 + L - sqrt(8 * L + L * L)) / 4, al = 1 - rr * rr, be = 2 * (2 - al) - 4 * sqrt(1 - al);
  return ab(s, r, al, be);
}
static int32_t f_euro(fs_t *s, int32_t r) { /* One Euro (Casiez 2012): cut-off rises with speed */
  const double g = gate_now(s, r), dt = T_US * 1e-6, tau = 1 / (2 * M_PI);
  const double mincut = 60, beta = 0.35, dcut = 150;
  const double ad = 1 / (1 + tau / dcut / dt);
  s->dx += ad * ((g - s->x) / dt - s->dx);
  const double fc = mincut + beta * fabs(s->dx), a = 1 / (1 + tau / fc / dt);
  s->x += a * (g - s->x);
  return (int32_t)lround(s->x * 16);
}
static int32_t f_window(fs_t *s, int32_t r) { /* mean of the last 1..16 readings that agree with the newest ones */
  const double g = gate_now(s, r);
  s->wi = (s->wi + 1) & 15; s->win[s->wi] = g; if (s->wn < 16) s->wn++;
  const double lim = 3.2 * (SD > 0.5 ? SD : 0.5);
  double sum = 0; int n = 0;
  for (int k = 0; k < s->wn; k++) {
    /* drop the old part once the mean of the newest half has left it */
    const double w = s->win[(s->wi - k) & 15];
    if (k >= 2 && fabs(w - sum / n) > lim) break;
    sum += w; n++;
  }
  s->wn = n;
  return (int32_t)lround(sum / n * 16);
}
static mf2_cfg_t cfg2;
static uint32_t calm;
static double calm_mean;
static int32_t f_new(fs_t *s, int32_t r) {
  (void)mf2_step(&s->k, &s->f, (uint32_t)r * 16u, (int32_t)(calm + cm_moved / 2), s->f <= REST + 12, cfg2);
  return (int32_t)s->f * 16 + s->k.frac;
}
typedef struct { const char *name; int32_t (*f)(fs_t *, int32_t); int fine; } filt_t;
static const filt_t FILT[] = {
    {"raw", f_raw, 0},          {"today", f_now, 0},      {"today-time", f_time, 0},
    {"ema-1/2", f_half, 0},     {"median3", f_med3, 0},   {"median5", f_med5, 0},
    {"alpha-beta", f_ab, 0},    {"kalman", f_kal, 0},     {"one-euro", f_euro, 0},
    {"window", f_window, 0},    {"new", f_new, 0},        {"new-idx", f_new, 1},           {"new-fine", f_new, 2},
    {"today-fine", f_now, 2},
};
#define NF ((int)(sizeof FILT / sizeof FILT[0]))

/* ---------- counts -> travel units ---------- */
/* fine 0: today (whole counts, table of whole units); 1: 1/16 counts into the
 * same table; 2: 1/16 units */
static double units_of(int32_t acc, int32_t rest16, int fine) {
  const int32_t span = (int32_t)SPAN;
  if (fine == 1) {
    const int32_t d = acc - rest16;
    return d <= 0 ? 0 : d >= span * 16 ? 255 : distance_lut[(uint32_t)d * 1023u / ((uint32_t)span * 16u)];
  }
  if (fine) { /* 1/16 travel units from the 1/16 counts, a smooth table */
    const double c = (acc - rest16) / 16.0;
    return c <= 0 ? 0 : c >= span ? 255 : floor(mm_of(c) * 255 / TRAVEL * 16 + 0.5) / 16;
  }
  const int32_t f = (acc + 8) >> 4, d = f - (rest16 >> 4);
  return d <= 0 ? 0 : d >= span ? 255 : distance_lut[(uint32_t)d * 1023u / (uint32_t)span];
}
#define MM(u) ((u) * TRAVEL / 255)

/* ---------- finger ---------- */
static double mj(double x) { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (10 - 15 * x + 6 * x * x); }
typedef struct { double t0, dur, from, to; double bounce; } leg_t; /* ms, mm */
typedef struct { leg_t l[4]; int n; double trem, f, ph; } move_t;
static double pos(const move_t *m, double t) {
  double p = m->l[0].from; const leg_t *g = NULL;
  for (int i = 0; i < m->n; i++)
    if (t >= m->l[i].t0) { g = &m->l[i]; p = g->from + (g->to - g->from) * mj((t - g->t0) / g->dur); }
  if (g && p >= TRAVEL) p = TRAVEL;
  if (g && g->bounce > 0 && g->to > TRAVEL) { /* hit the bottom: damped bounce */
    double lo = 0, hi = 1; const double y = (TRAVEL - g->from) / (g->to - g->from);
    for (int k = 0; k < 30; k++) { const double c = (lo + hi) / 2; if (mj(c) < y) lo = c; else hi = c; }
    const double h = t - (g->t0 + lo * g->dur);
    if (h > 0) p = TRAVEL - g->bounce * fabs(sin(2 * M_PI * 0.11 * h)) * exp(-h / 2.5);
  } else if (m->trem > 0 && p > 0.05)
    p += m->trem * sin(2 * M_PI * m->f * t / 1000 + m->ph);
  return p > TRAVEL ? TRAVEL : p < 0 ? 0 : p;
}
static double leg_ms(double mm, double v) { return 1.875 * fabs(mm) / v * 1000; } /* top speed v mm/s */

/* ---------- results ---------- */
typedef struct { double s, s2, mx, w; double *v; int n, cap; } acc_t;
static void put(acc_t *a, double x) {
  if (a->n == a->cap) { a->cap = a->cap ? a->cap * 2 : 1024; a->v = realloc(a->v, (size_t)a->cap * sizeof *a->v); }
  a->v[a->n++] = x; a->s += x; a->s2 += x * x; if (fabs(x) > a->mx) a->mx = fabs(x);
}
static int cmpd(const void *a, const void *b) { const double x = *(const double *)a, y = *(const double *)b; return (x > y) - (x < y); }
static double pct(acc_t *a, double p) {
  if (!a->n) return NAN;
  qsort(a->v, (size_t)a->n, sizeof *a->v, cmpd);
  int i = (int)(p * (a->n - 1) + 0.5); return a->v[i];
}
static double mean(const acc_t *a) { return a->n ? a->s / a->n : NAN; }
static double rms(const acc_t *a) { return a->n ? sqrt(a->s2 / a->n) : NAN; }
static double sdev(const acc_t *a) { const double m = mean(a); return sqrt(fmax(0, a->s2 / a->n - m * m)); }

#define NAP 4
#define NRT 3
#define NCL 3
static const double AP[NAP] = {0.1, 0.4, 1.0, 1.8}, RTD[NRT] = {0.05, 0.10, 0.15};
static const char *CLASS[NCL] = {"slow", "normal", "slam"};
typedef struct {
  acc_t rest, hold[3], track[NCL], act[NCL][NAP], actf[NCL], let[NCL][NRT], re[NCL][NRT], lagn[NCL];
  double lag_num[NCL], lag_den[NCL];
  double fp_rest; double fp_hold[3][NRT]; double minrt[4], swing[4]; double nfloor; int spike_max;
} res_t;
static res_t R[NF];
static int first = 0, last = NF;
static bool use(int f) { const char *o = getenv("ONLY"); return !o || !strcmp(o, FILT[f].name); }

/* one Rapid Trigger decision, as matrix.c (a move also needs guard counts) */
typedef struct { double ext; int32_t ext_adc; bool down; } rt_t;

#define NCAL 40
static double nf_cal[NF][NCAL]; static uint8_t calm_cal[NCAL];
static void noise_floor_of(int fi, int k) { /* matrix_recalibrate: 500 ms */
  noise_t z = {.next_led = 1e9}; /* the lights are still off */
  fs_t s; int32_t lo = 1 << 20, hi = 0, peak = 0;
  calm = MF2_CALM_OFF; cm_moved = 0;
  for (int i = 0; i < (int)(500000 / T_US); i++) {
    const int32_t raw = (int32_t)floor(REST + noise_step(&z, i * T_US / 1000) + 0.5);
    if (!i) seed_f(&s, raw);
    const int32_t f = (FILT[fi].f(&s, raw) + 8) >> 4;
    if (i >= 16) { lo = f < lo ? f : lo; hi = f > hi ? f : hi; peak = abs(s.k.trend) > peak ? abs(s.k.trend) : peak; }
  }
  nf_cal[fi][k] = (hi - lo) * 2 + 2; R[fi].nfloor += nf_cal[fi][k] / NCAL;
  if (FILT[fi].f == f_new) calm_cal[k] = mf2_calm_boot((uint32_t)peak, cfg2);
}

/* matrix_rt_guard: at least 5 counts, or the noise floor */
static int32_t guard_of(double floor_counts) {
  const int32_t g = (int32_t)lround(floor_counts);
  return g > 5 ? g : 5;
}

static void bench_scan(double hours, int trials) {
  double nf[NF]; uint32_t calm_sum = 0;
  for (int f = 0; f < NF; f++)
    if (use(f)) for (int k = 0; k < NCAL; k++) noise_floor_of(f, k);
  for (int k = 0; k < NCAL; k++) calm_sum += calm_cal[k];
  calm_mean = calm_sum / (double)NCAL;
  /* rest and holds: noise, false events, least usable Rapid Trigger */
  static const double depth[5] = {0, 0.4, 1.0, 2.5, 3.6};
  for (int dp = 0; dp < 5; dp++) {
    calm = (uint32_t)lround(calm_mean); for (int f = 0; f < NF; f++) nf[f] = R[f].nfloor;
    noise_t z = {0}; fs_t s[NF]; rt_t rt[NF][NRT]; double lo[NF], top[NF];
    memset(rt, 0, sizeof rt);
    const long n = (long)(hours * 3.6e9 / T_US);
    /* tremor only in the false event runs of the holds: 0.02 mm is real movement */
    for (int f = 0; f < NF; f++) { top[f] = -1e9; lo[f] = 1e9; }
    bool on[NF] = {0};
    for (long i = 0; i < n; i++) {
      const double t = i * T_US / 1000;
      const int32_t raw = (int32_t)floor(REST + counts_of(depth[dp]) + noise_step(&z, t) + 0.5);
      for (int f = 0; f < NF; f++) {
        if (!use(f)) continue;
        if (!i) seed_f(&s[f], raw);
        const int32_t acc = FILT[f].f(&s[f], raw);
        if (i < 200) continue;
        const int32_t r16 = (int32_t)lround(REST * 16);
        if (i % 7 == 0) {
          /* (at rest: both sides of the noise, at the slope of the top) */
          const double e = dp ? mm_of(acc / 16.0 - REST) - depth[dp] : (acc / 16.0 - REST) * mm_of(1);
          put(dp ? &R[f].hold[dp > 1 ? dp - 2 : 0] : &R[f].rest, e);
        }
        const double u = units_of(acc, r16, FILT[f].fine);
        if (!dp) { /* at rest, actuation 0.1 mm without the noise floor's help */
          const bool p = u >= 6.375; if (p && !on[f]) R[f].fp_rest++; on[f] = p; continue;
        }
        if (u > top[f]) top[f] = u;
        if (u < lo[f]) lo[f] = u;
        if (dp < 2) continue;
        const int32_t ad = (acc + 8) >> 4, guard = guard_of(nf[f]);
        for (int k = 0; k < NRT; k++) { /* Rapid Trigger in a hold, with matrix.c's guard */
          rt_t *q = &rt[f][k]; const double need = RTD[k] * 255 / TRAVEL;
          if (i == 200) { q->ext = u; q->ext_adc = ad; q->down = true; }
          if (q->down ? ad > q->ext_adc : ad < q->ext_adc) q->ext_adc = ad;
          const bool moved = abs(q->ext_adc - ad) >= guard;
          if (moved && (q->down ? q->ext - u >= need : u - q->ext >= need)) { q->down = !q->down; q->ext = u; q->ext_adc = ad; R[f].fp_hold[dp - 2][k]++; }
          else if (q->down ? u > q->ext : u < q->ext) q->ext = u;
        }
      }
    }
    if (dp) for (int f = 0; f < NF; f++) if (use(f)) {
      /* least Rapid Trigger that works: over the noise's whole swing and over the guard */
      const double c = counts_of(depth[dp]), g = mm_of(c + guard_of(nf[f])) - depth[dp], w = MM(top[f] - lo[f]);
      R[f].minrt[dp - 1] = w > g ? w : g; R[f].swing[dp - 1] = w;
    }
  }
  for (int f = 0; f < NF; f++) { R[f].fp_rest /= hours; for (int d = 0; d < 3; d++) for (int k = 0; k < NRT; k++) R[f].fp_hold[d][k] /= hours; }

  /* strokes */
  for (int c = 0; c < NCL; c++)
    for (int tr = 0; tr < trials; tr++) {
      calm = calm_cal[tr % NCAL]; for (int f = 0; f < NF; f++) nf[f] = nf_cal[f][tr % NCAL];
      const double vlo[3] = {5, 40, 400}, vhi[3] = {20, 200, 800};
      const double v = U(vlo[c], vhi[c]), v2 = U(vlo[c], vhi[c]) * (c == 2 ? 0.6 : 1.3), v3 = U(vlo[c], vhi[c]);
      const double D = c == 2 ? U(4.3, 5.0) : U(2.4, 4.3), back = U(0.4, 1.6), hold = U(25, 60);
      const double bot = D > TRAVEL ? TRAVEL : D;
      move_t m = {.n = 3, .trem = 0.004, .f = U(8, 12), .ph = U(0, 6.28)};
      const double lead = 12 + U(0, T_US / 1000);
      m.l[0] = (leg_t){lead, leg_ms(D, v), 0, D, c == 2 ? U(0.02, 0.10) : 0};
      m.l[1] = (leg_t){lead + m.l[0].dur + hold, leg_ms(back, v2), bot, bot - back, 0};
      m.l[2] = (leg_t){m.l[1].t0 + m.l[1].dur + U(0, 8), leg_ms(back, v3), bot - back, bot, 0};
      const double lift = m.l[1].t0, again = m.l[2].t0, end = again + m.l[2].dur + 5;
      /* the truth, every 4 us (slow strokes: 40) */
      const double fine = c == 0 ? 0.04 : c == 1 ? 0.01 : 0.004;
      double t_ap[NAP], t_let[NRT], t_re[NRT], deep = 0, up = 9;
      for (int k = 0; k < NAP; k++) t_ap[k] = -1;
      for (int k = 0; k < NRT; k++) t_let[k] = t_re[k] = -1;
      for (double t = lead; t < end; t += fine) {
        const double p = pos(&m, t);
        for (int k = 0; k < NAP; k++) if (t_ap[k] < 0 && p >= AP[k]) t_ap[k] = t;
        if (t < lift) deep = p; /* the level held when the lift begins */
        else if (t < again) {
          if (p > deep) deep = p;
          for (int k = 0; k < NRT; k++) if (t_let[k] < 0 && deep - p >= RTD[k]) t_let[k] = t;
          up = p < up ? p : up;
        } else {
          up = p < up ? p : up;
          for (int k = 0; k < NRT; k++) if (t_re[k] < 0 && p - up >= RTD[k]) t_re[k] = t;
        }
      }
      noise_t z = {0}; fs_t s[NF]; bool f_done[NF] = {0}, a_done[NF][NAP] = {{0}}, l_done[NF][NRT] = {{0}}, r_done[NF][NRT] = {{0}};
      double ex[NF], eu[NF]; int32_t xa[NF], ua[NF];
      z.next_led = U(0, 40);
      for (int f = 0; f < NF; f++) { ex[f] = -1; eu[f] = 1e9; xa[f] = 0; ua[f] = 1 << 20; }
      double before = 0;
      for (long i = 0; i * T_US / 1000 < end; i++) {
        const double t = i * T_US / 1000, p = pos(&m, t), sp = (p - before) / (T_US / 1000);
        before = p;
        const int32_t raw = (int32_t)floor(REST + counts_of(p) + noise_step(&z, t) + 0.5);
        for (int f = 0; f < NF; f++) {
          if (!use(f)) continue;
          if (!i) seed_f(&s[f], raw);
          const int32_t acc = FILT[f].f(&s[f], raw);
          if (t < 4) continue;
          const int32_t r16 = (int32_t)lround(REST) * 16;
          const double u = units_of(acc, r16, FILT[f].fine), mm = mm_of(acc / 16.0 - REST);
          const int32_t a = (acc + 8) >> 4;
          if ((fabs(sp) > 0.001 * vlo[c] && t < lift) || (t >= lift && fabs(sp) > 0.001 * vlo[c])) {
            put(&R[f].track[c], mm - p);
            R[f].lag_num[c] += (p - mm) * sp; R[f].lag_den[c] += sp * sp;
          }
          for (int k = 0; k < NAP; k++)
            if (!a_done[f][k] && t_ap[k] > 0 && u >= AP[k] * 255 / TRAVEL && t > t_ap[k] - 8) { a_done[f][k] = true; put(&R[f].act[c][k], t - t_ap[k]); }
          if (!f_done[f] && a > REST + lround(nf[f]) && t > t_ap[0] - 8) { f_done[f] = true; put(&R[f].actf[c], t - t_ap[0]); }
          const int32_t guard = guard_of(nf[f]);
          if (t < again || (t >= lift && !l_done[f][0])) {
            if (t < lift) { if (t > lift - 12) { ex[f] = u > ex[f] ? u : ex[f]; xa[f] = a > xa[f] ? a : xa[f]; } }
            else {
              if (u > ex[f]) ex[f] = u;
              if (a > xa[f]) xa[f] = a;
              for (int k = 0; k < NRT; k++)
                if (!l_done[f][k] && t_let[k] > 0 && ex[f] - u >= RTD[k] * 255 / TRAVEL && xa[f] - a >= guard) {
                  l_done[f][k] = true; put(&R[f].let[c][k], t - t_let[k]);
                }
            }
          }
          if (t >= lift) {
            if (u < eu[f] && t < again + 6) eu[f] = u;
            if (a < ua[f] && t < again + 6) ua[f] = a;
            if (t >= again - 4)
              for (int k = 0; k < NRT; k++)
                if (!r_done[f][k] && t_re[k] > 0 && u - eu[f] >= RTD[k] * 255 / TRAVEL && a - ua[f] >= guard) {
                  r_done[f][k] = true; put(&R[f].re[c][k], t - t_re[k]);
                }
          }
        }
      }
    }
  /* one wild reading: how far does the filtered value move, at rest */
  for (int f = 0; f < NF; f++) {
    if (!use(f)) continue;
    R[f].spike_max = 0;
    for (int amp = -400; amp <= 400; amp += 5) {
      fs_t s; seed_f(&s, 1400); cm_moved = 0;
      for (int i = 0; i < 60; i++) {
        const int32_t acc = FILT[f].f(&s, i == 40 ? 1400 + amp : 1400);
        const int m = abs(acc - 1400 * 16);
        if (m > R[f].spike_max) R[f].spike_max = m;
      }
    }
  }
}

/* Speed as Intent Trigger takes it (soul_speed_feed: travel now minus travel
 * at least 1.5 ms ago), from whole travel units (today) or 1/16 units */
static void bench_speed(void) {
  static const double V[] = {0, 20, 60, 150};
  printf("  speed error, mm/s rms (whole units / sixteenths): ");
  for (int vi = 0; vi < 4; vi++) {
    printf(" at %.0f mm/s:", V[vi]);
    for (int f = 0; f < NF; f++) {
      if (FILT[f].fine || !use(f) || (FILT[f].f != f_now && FILT[f].f != f_new)) continue;
      double e8 = 0, e12 = 0; long n = 0; const int back = (int)ceil(1500 / T_US - 1e-9);
      for (int tr = 0; tr < 400; tr++) {
        noise_t z = {0}; fs_t s; double h8[1200], h12[1200]; const double p0 = U(0.2, 0.5);
        const int len = V[vi] > 0 ? (int)((3.4 - p0) / V[vi] * 1e6 / T_US) : 600, m = len < 1200 ? len : 1200;
        for (int i = 0; i < m; i++) {
          const double p = p0 + V[vi] * i * T_US * 1e-6;
          const int32_t raw = (int32_t)floor(REST + counts_of(p) + noise_step(&z, i * T_US / 1000) + 0.5);
          if (!i) seed_f(&s, raw);
          const int32_t acc = FILT[f].f(&s, raw);
          h8[i] = units_of(acc, (int32_t)REST * 16, 0); h12[i] = units_of(acc, (int32_t)REST * 16, 2);
          if (i > back + 40) {
            const double k = MM(1) / (back * T_US * 1e-6), a = (h8[i] - h8[i - back]) * k - V[vi], b = (h12[i] - h12[i - back]) * k - V[vi];
            e8 += a * a; e12 += b * b; n++;
          }
        }
      }
      if (n) printf(" %s %.1f / %.1f", FILT[f].name, sqrt(e8 / n), sqrt(e12 / n)); else printf(" %s -", FILT[f].name);
    }
    printf(";");
  }
  printf("\n");
}

static double env(const char *n, double d) { const char *v = getenv(n); return v ? atof(v) : d; }

int main(void) {
  fit_lut();
  SD = env("SD", SD); PINK = env("PINK", PINK); LED = env("LED", LED); LEAK = env("LEAK", LEAK);
  SPAN = env("SPAN", SPAN);
  for (int i = 0; i < 8; i++) { char k[4]; snprintf(k, sizeof k, "P%d", i); PAR[i] = env(k, -1); }
  const int trials = (int)env("TRIALS", 1500); const double hours = env("HOURS", 0.5), one = env("SCAN", 0);
  const bool brief = env("BRIEF", 0) > 0;
  printf("curve a = %.5f: %.2f counts per 1/255 travel at the top, %.2f at the bottom; 1 count = %.4f mm at the top, %.4f at the bottom\n",
         lut_a, counts_of(TRAVEL / 255), SPAN - counts_of(TRAVEL * 254 / 255), mm_of(1), TRAVEL - mm_of(SPAN - 1));
  printf("noise: sd %.2f white, 1/f x %.2f, LED steps %.0f counts, leak %.0f\n", SD, PINK, LED, LEAK);
  static const double scans[] = {768.6, 418.6, 238.1, 200.0};
  for (int si = 0; si < 4; si++) {
    T_US = scans[si]; if (one > 0) { if (si) break; T_US = one; }
    rs = 88172645463325252ull; memset(R, 0, sizeof R);
    cfg2 = MF2_CFG(T_US);
    if (PAR[1] >= 0) cfg2 = (mf2_cfg_t){(uint8_t)PAR[1], (uint8_t)PAR[2], (uint8_t)PAR[3], (uint8_t)PAR[4], cfg2.spike};
    bench_scan(hours, trials);
    if (!brief) printf("\nkey level after calibration (mean): %.0f / 16 counts", calm_mean);
    printf("\n=== %.0f scans/s (%.1f us) ===\n", 1e6 / T_US, T_US);
    printf("%-11s %6s %6s %6s| %-20s| %-20s| %-20s| %-34s| %-20s| %-20s| %-15s| %s\n", "", "rest", "p99.9", "floor", "tracking rms um", "tracking max um", "lag ms (s/n/slam)",
           "act normal floor/.1/.4/1.0/1.8", "let-go .05/.1/.15 n", "re-press .05/.1/.15 n", "slam act.1/let/re", "min RT um at .4/1/2.5/3.6 mm; false at rest /h; spike");
    for (int f = first; f < last; f++) {
      if (!use(f)) continue;
      res_t *r = &R[f];
      acc_t absr = {0}; for (int i = 0; i < r->rest.n; i++) put(&absr, fabs(r->rest.v[i]));
      printf("%-11s %6.1f %6.1f %6.1f|", FILT[f].name, 1000 * rms(&r->rest), 1000 * pct(&absr, 0.999), r->nfloor); free(absr.v);
      for (int c = 0; c < 3; c++) printf(" %6.1f", 1000 * rms(&r->track[c])); printf("|");
      for (int c = 0; c < 3; c++) printf(" %6.0f", 1000 * r->track[c].mx); printf("|");
      for (int c = 0; c < 3; c++) printf(" %6.2f", r->lag_num[c] / r->lag_den[c]); printf("|");
      printf(" %6.2f", mean(&r->actf[1]));
      for (int k = 0; k < NAP; k++) printf(" %6.2f", mean(&r->act[1][k])); printf("|");
      for (int k = 0; k < NRT; k++) printf(" %6.2f", mean(&r->let[1][k])); printf("|");
      for (int k = 0; k < NRT; k++) printf(" %6.2f", mean(&r->re[1][k])); printf("|");
      printf(" %4.2f %4.2f %4.2f |", mean(&r->act[2][0]), mean(&r->let[2][1]), mean(&r->re[2][1]));
      for (int k = 0; k < 4; k++) printf(" %4.0f", 1000 * r->minrt[k]);
      printf("; %.0f; %.1f; swing", r->fp_rest, r->spike_max / 16.0);
      for (int k = 0; k < 4; k++) printf(" %.0f", 1000 * r->swing[k]);
      printf("; false/h %.0f %.0f %.0f; slow press", r->fp_hold[0][0], r->fp_hold[0][1], r->fp_hold[1][0]);
      printf(" %.2f", mean(&r->actf[0]));
      for (int k = 0; k < NAP; k++) printf(" %.2f", mean(&r->act[0][k]));
      printf(" let %.2f %.2f re %.2f %.2f\n", mean(&r->let[0][0]), mean(&r->let[0][1]), mean(&r->re[0][0]), mean(&r->re[0][1]));
    }
    if (brief) continue;
    calm = (uint32_t)lround(calm_mean); bench_speed();
    printf("  p99 of the late side (ms), and spread (sd):\n");
    for (int f = first; f < last; f++) {
      if (!use(f)) continue;
      res_t *r = &R[f]; printf("  %-11s", FILT[f].name);
      for (int c = 0; c < 3; c++) {
        printf(" %s: act", CLASS[c]);
        for (int k = 0; k < NAP; k++) printf(" %.2f(%.2f,%.2f)", mean(&r->act[c][k]), pct(&r->act[c][k], .99), sdev(&r->act[c][k]));
        printf(" let"); for (int k = 0; k < NRT; k++) printf(" %.2f(%.2f)", mean(&r->let[c][k]), pct(&r->let[c][k], .99));
        printf(" re"); for (int k = 0; k < NRT; k++) printf(" %.2f(%.2f)", mean(&r->re[c][k]), pct(&r->re[c][k], .99));
        printf(" |");
      }
      printf(" false/h hold 1.0:"); for (int k = 0; k < NRT; k++) printf(" %.0f", r->fp_hold[0][k]);
      printf(" 2.5:"); for (int k = 0; k < NRT; k++) printf(" %.0f", r->fp_hold[1][k]);
      printf("\n");
    }
  }
  return 0;
}
