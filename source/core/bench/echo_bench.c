/* Echo Guard benchmark (2.11): six keys (Q W E / A S D) played by three
 * fingers, run through the real core (soul_core.c) the way fw/src/matrix.c
 * runs it in Lowest point mode: neighbour shadow, Intent Trigger with the
 * learned speed step, Lowest point learning, and (with ECHO=1) Echo Guard.
 *
 * EVERY STROKE AND EVERY FINGER COUPLING HERE IS A MODEL, NOT A MEASUREMENT.
 * The coupling ratios and lags come from the finger-enslaving literature
 * (research/flagship-2026-12-22/05-biomechanics.md) turned into key travel by
 * guesswork. Read the results as "which settings win in a fair fight", not
 * as real misclick rates. Real traces (the event log) are what settle it.
 *
 * What is played (random, Poisson-like, 150-600 ms between actions):
 *   - single presses of W A S D (taps, holds, Rapid-Trigger-style re-presses)
 *   - counter-strafes: A held, D pressed -20..+40 ms around A's release
 *   - diagonals: W + A or W + D, the second key 0-40 ms later; a share of
 *     them (SOFT) pressed softly and slowly (0.7-1.4 mm, 20-60 ms)
 *   - Q / E presses (ring / index finger reach)
 *   - brushes: a shallow touch on any key (0.16-0.47 mm, 2-12 ms)
 * Each strike drags the other two fingers' home keys (A ring, W middle,
 * D index) with it: a fraction r of the striking key's travel, L ms later,
 * dying away to a smaller held share. r is drawn per strike up to a maximum
 * that depends on the finger pair (middle -> ring the strongest).
 *
 * Env: ECHO=0|1, SEEDS=n, ACTIONS=n (per seed), COUPLE=x (scales every
 * coupling ratio, 1 = the model), SOFT=x (share of soft diagonals),
 * DT=us (scan period, 645 = MAD68), LAG=ms (max lag), TRACE=1.
 * Build: make -C core bench (see core/Makefile)
 */
#include "../soul_core.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define NK 6
enum { KQ, KW, KE, KA, KS, KD };
static const char *KN[NK] = {"Q", "W", "E", "A", "S", "D"};
/* key positions in quarter keys (x, width, row): Tab is 1.5 wide, Caps 1.75 */
static const uint8_t X4[NK] = {6, 10, 14, 7, 11, 15};
static const uint8_t W4[NK] = {4, 4, 4, 4, 4, 4};
static const uint8_t ROW[NK] = {1, 1, 1, 2, 2, 2};
/* fingers: 0 ring (Q A), 1 middle (W S), 2 index (E D) */
static const int FINGER[NK] = {0, 1, 2, 0, 1, 2};
static const int HOME[3] = {KA, KW, KD};

static uint32_t DT = 645;
static double COUPLE = 1.0, SOFT = 0.5, LAGMAX = 25;
static int ECHO = 1, TRACE = 0;

static uint64_t rs;
static double urand(void) {
  rs ^= rs << 13; rs ^= rs >> 7; rs ^= rs << 17;
  return (double)(rs >> 11) / 9007199254740992.0;
}
static double U(double a, double b) { return a + (b - a) * urand(); }
static double smooth(double x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return x * x * x * (10 - 15 * x + 6 * x * x);
}

/* ---------- strokes ---------- */
enum { T_PRESS, T_SOFT, T_BRUSH, T_ECHO, T_N };
static const char *TN[T_N] = {"press", "soft", "brush", "echo"};
typedef struct {
  int key, type;
  double t0, D, Td, hold, Tu;
  double A, f;          /* tremor while held (units, Hz) */
  double lift, lt;      /* Rapid-Trigger-style re-press in the hold */
  double keep, tau;     /* echo: share kept while held, decay (ms) */
  int src;              /* echo: the stroke it follows */
  /* results */
  int fired; double fire_t; double cross_t;
  int extra, refired;
} stroke_t;

static stroke_t *S;
static int NS, CAP;
static int add(stroke_t s) {
  if (NS == CAP) { CAP = CAP ? CAP * 2 : 4096; S = realloc(S, sizeof(*S) * (size_t)CAP); }
  S[NS] = s;
  return NS++;
}
static double send(const stroke_t *s) { return s->t0 + s->Td + s->hold + s->Tu; }

static double press_pos(const stroke_t *s, double t) {
  t -= s->t0;
  if (t <= 0) return 0;
  if (t < s->Td) return s->D * smooth(t / s->Td);
  t -= s->Td;
  if (t < s->hold) {
    double p = s->D;
    if (s->A > 0) p -= s->A * (1 - cos(2 * M_PI * s->f * t / 1000.0)) / 2;
    if (s->lift > 0) {
      double a = s->hold / 2 - s->lt;
      if (t >= a && t < a + 2 * s->lt) {
        double x = (t - a) / s->lt;
        p -= s->lift * (x < 1 ? smooth(x) : 1 - smooth(x - 1));
      }
    }
    return p;
  }
  t -= s->hold;
  if (t < s->Tu) return s->D * (1 - smooth(t / s->Tu));
  return 0;
}

/* An echo follows its source stroke's travel, scaled, lagged, then dies away
 * to `keep` of its peak while the source is held, and lets go with it. */
static double echo_pos(const stroke_t *e, double t) {
  const stroke_t *m = &S[e->src];
  double tl = t - e->t0; /* e->t0 = source start + lag */
  if (tl <= 0) return 0;
  double mp = press_pos(m, m->t0 + tl);
  double strike_end = m->Td;
  double decay = tl > strike_end ? e->keep + (1 - e->keep) * exp(-(tl - strike_end) / e->tau) : 1;
  return e->D * mp / (m->D > 1 ? m->D : 1) * decay;
}

static double stroke_pos(const stroke_t *s, double t) {
  return s->type == T_ECHO ? echo_pos(s, t) : press_pos(s, t);
}

/* coupling maximum from finger a striking to finger b (share of travel) */
static double cmax(int a, int b) {
  static const double m[3][3] = {
      {0, 0.25, 0.08},  /* ring -> middle, index */
      {0.35, 0, 0.20},  /* middle -> ring, index */
      {0.10, 0.22, 0}}; /* index -> ring, middle */
  return m[a][b] * COUPLE;
}

static void echoes_of(int si) {
  const stroke_t m = S[si];
  int fa = FINGER[m.key];
  for (int fb = 0; fb < 3; fb++) {
    if (fb == fa) continue;
    int k = HOME[fb];
    /* about a third of strikes leave a finger nearly still */
    double r = urand() < 0.35 ? U(0, 0.03) : U(0, cmax(fa, fb));
    if (r * m.D < 3) continue;
    stroke_t e = {0};
    e.key = k; e.type = T_ECHO; e.src = si;
    e.t0 = m.t0 + U(0, LAGMAX);
    e.D = r * m.D; e.keep = U(0, 0.3); e.tau = U(20, 80);
    e.Td = m.Td; e.hold = m.hold; e.Tu = m.Tu;
    add(e);
  }
}

/* a key's previous press is over (a key cannot be pressed twice at once) */
static double busy[NK];
static int press(int key, double t, int soft) {
  stroke_t s = {0};
  if (t < busy[key] + 40) t = busy[key] + 40;
  s.key = key; s.t0 = t;
  if (soft) {
    s.type = T_SOFT; s.D = U(45, 90); s.Td = U(20, 60); s.hold = U(60, 300); s.Tu = U(8, 20);
  } else {
    s.type = T_PRESS;
    double k = urand();
    if (k < 0.45) { s.D = U(64, 200); s.Td = U(8, 25); s.hold = U(30, 150); s.Tu = U(6, 14); }
    else if (k < 0.8) { s.D = U(180, 255); s.Td = U(10, 35); s.hold = U(200, 900); s.Tu = U(8, 18);
      s.A = U(1, 6); s.f = U(8, 12); }
    else { s.D = U(120, 220); s.Td = U(8, 20); s.hold = U(150, 400); s.Tu = U(6, 14);
      s.lift = U(25, 50); s.lt = U(8, 15); }
  }
  int i = add(s);
  busy[key] = send(&S[i]);
  echoes_of(i);
  return i;
}

static double gen_actions(int n) {
  double t = 200;
  for (int k = 0; k < NK; k++) busy[k] = -1000;
  for (int a = 0; a < n; a++) {
    double r = urand();
    if (r < 0.40) {
      static const int mv[4] = {KW, KA, KS, KD};
      press(mv[(int)(urand() * 4) & 3], t, 0);
    } else if (r < 0.55) {
      int i = press(KA, t, 0);
      stroke_t *s = &S[i];
      s->hold = U(80, 300); s->A = 0; s->lift = 0;
      busy[KA] = send(s);
      press(KD, t + s->Td + s->hold + U(-20, 40), 0);
    } else if (r < 0.75) {
      int first = urand() < 0.5 ? KA : KD;
      int a1 = urand() < 0.5;
      double gap = U(0, 40);
      int soft = urand() < SOFT;
      press(a1 ? KW : first, t, 0);
      press(a1 ? first : KW, t + gap, soft);
    } else if (r < 0.85) {
      press(urand() < 0.5 ? KQ : KE, t, 0);
    } else {
      stroke_t b = {0};
      b.key = (int)(urand() * NK) % NK; b.type = T_BRUSH; b.t0 = t;
      if (b.t0 < busy[b.key] + 40) b.t0 = busy[b.key] + 40;
      b.D = U(10, 30); b.Td = U(2, 12); b.hold = 0; b.Tu = U(2, 10);
      add(b);
    }
    t += U(150, 600);
  }
  return t + 1500;
}

/* ---------- firmware model (fw/src/matrix.c, Lowest point mode) ---------- */
static soul_nb_t nb[NK], enb[NK];
static soul_shadow_t sh;
static soul_echo_t echo;
static intent_state_t st[NK];
static lp_key_t lk[NK];
static lp_learned_t ll[NK];

static bool is_move(int k) { return k == KW || k == KA || k == KS || k == KD; }
static bool is_pair(int a, int b) {
  return (a == KA && b == KD) || (a == KD && b == KA) ||
         (a == KW && b == KS) || (a == KS && b == KW);
}
static bool shadow_exempt(uint8_t a, uint8_t b) { return (is_move(a) && is_move(b)) || is_pair(a, b); }
static bool echo_exempt(uint8_t a, uint8_t b) { return is_pair(a, b); }

typedef struct { long n, fired, extra, planned, lost, first_hits, lost_after_hit; double dsum; double *d; long dn, dcap; } stat_t;
// press_pos reaches the top of the intentional lift halfway through
// the hold. Credit one edge on each side, even if the first is absent.
static void score_edge(stroke_t *s, double t) {
  const double hold_start = s->t0 + s->Td;
  if (s->lift > 0 && t >= hold_start + s->hold / 2) {
    if (!s->refired && t < hold_start + s->hold)
      s->refired = 1;
    else
      s->extra++;
  } else if (!s->fired) {
    s->fired = 1;
    s->fire_t = t;
  } else {
    s->extra++;
  }
}

static void score_repress(stat_t *x, const stroke_t *s) {
  x->extra += s->extra;
  if (s->lift <= 0)
    return;
  x->planned++;
  x->lost += !s->refired;
  if (s->fired) {
    x->first_hits++;
    x->lost_after_hit += !s->refired;
  }
}

static stat_t ST[T_N];
static void stat_delay(stat_t *s, double v) {
  if (s->dn == s->dcap) { s->dcap = s->dcap ? s->dcap * 2 : 1024; s->d = realloc(s->d, sizeof(double) * (size_t)s->dcap); }
  s->d[s->dn++] = v; s->dsum += v;
}
static int cmpd(const void *a, const void *b) {
  double x = *(const double *)a, y = *(const double *)b;
  return x < y ? -1 : x > y;
}

static void run_seed(int seed, int actions) {
  rs = 0x9E3779B97F4A7C15ull * (uint64_t)(seed + 1) ^ 0x51ull;
  NS = 0;
  double tend = gen_actions(actions);
  memset(&sh, 0, sizeof sh);
  soul_echo_reset(&echo);
  memset(st, 0, sizeof st);
  for (int k = 0; k < NK; k++) lp_reset_key_as(&lk[k], &ll[k], !is_move(k));
  /* strokes in order of start; the ones going on now in `act` */
  int *ord = malloc(sizeof(int) * (size_t)NS), *act = malloc(sizeof(int) * (size_t)NS);
  for (int i = 0; i < NS; i++) ord[i] = i;
  for (int i = 1; i < NS; i++) { /* insertion sort: nearly sorted already */
    int v = ord[i], j = i;
    while (j > 0 && S[ord[j - 1]].t0 > S[v].t0) { ord[j] = ord[j - 1]; j--; }
    ord[j] = v;
  }
  int next = 0, na = 0;
  bool prev[NK] = {0};
  uint32_t now = 0;
  for (double t = 0; t < tend; t += DT / 1000.0) {
    now += DT;
    while (next < NS && S[ord[next]].t0 <= t) act[na++] = ord[next++];
    for (int a = 0; a < na;)
      if (send(&S[act[a]]) + 400 < t) act[a] = act[--na]; else a++;
    double pos[NK] = {0};
    for (int a = 0; a < na; a++) pos[S[act[a]].key] += stroke_pos(&S[act[a]], t);
    soul_shadow_begin(&sh, nb, NK, shadow_exempt, now);
    for (int k = 0; k < NK; k++) {
      int r = (int)lround(pos[k]) + (int)(urand() * 4);
      if (r > 255) r = 255;
      uint8_t raw = (uint8_t)r;
      soul_key_t user = SOUL_KEY_DEFAULT, eff;
      uint8_t firm;
      lp_effective(&user, &ll[k], 128, &eff, &firm);
      uint8_t d = soul_dead_zone(&eff, raw);
      st[k].echo_min = ECHO ? soul_echo_need(&echo, &sh, enb, NK, echo_exempt, (uint32_t)k, firm, st[k].pressed, now) : 0;
      bool now_p = intent_step_cfm(&st[k], &eff, firm, 0, 0, true, d, raw, now,
                                   soul_shadowed(&sh, (uint32_t)k), lp_confirm_us(&ll[k]));
      lp_feed(&lk[k], &ll[k], raw, 128, &st[k], now);
      soul_shadow_note(&sh, (uint32_t)k, raw, st[k].speed.last);
      soul_echo_note(&echo, (uint32_t)k, raw, st[k].speed.last, now);
      soul_echo_after(&echo, (uint32_t)k, now_p && !prev[k], st[k].echo_min > 0, st[k].echo_held, raw, now);
      if (now_p && !prev[k]) {
        /* who owns this fire: a real press of this key going on now, else
         * the unwanted movement with the most travel now */
        int own = -1; double best = -1;
        for (int a = 0; a < na; a++) {
          const stroke_t *c = &S[act[a]];
          if (c->key != k || send(c) + 30 < t) continue;
          double p = stroke_pos(c, t) + ((c->type == T_PRESS || c->type == T_SOFT) ? 1000 : 0);
          if (p > best) { best = p; own = act[a]; }
        }
        if (own >= 0) {
          stroke_t *c = &S[own];
          score_edge(c, t);
          if (TRACE && c->type == T_ECHO)
            printf("echo-fire %s from %s: %s since-src %.1f ms raw %u src-pos %.0f echo-min %u shadowed %d\n", KN[k], KN[S[c->src].key],
                   st[k].by_intent ? "early" : "firm", t - S[c->src].t0, raw, press_pos(&S[c->src], t), st[k].echo_min,
                   soul_shadowed(&sh, (uint32_t)k));
          if (TRACE > 1 && c->type == T_ECHO) {
            int m = S[c->src].key;
            printf("   firm=%u m=%s fresh=%u striking=%u age=%.1f peak=%d vm=%d dm=%u | vk=%d dk=%u\n", firm, KN[m],
                   SOUL_ECHO_BIT(echo.fresh, m), SOUL_ECHO_BIT(echo.striking, m), 0.0,
                   echo.peak[m], sh.v[m], sh.d[m], sh.v[k], sh.d[k]);
          }
        }
      }
      prev[k] = now_p;
    }
  }
  free(ord); free(act);
  for (int i = 0; i < NS; i++) {
    stroke_t *s = &S[i];
    stat_t *x = &ST[s->type];
    x->n++;
    if (s->fired) {
      x->fired++;
      if (s->type == T_PRESS || s->type == T_SOFT) {
        /* delay from the true travel reaching 0.1 mm (6 units) */
        double tc = s->t0;
        while (tc < send(s) && press_pos(s, tc) < 6) tc += 0.05;
        stat_delay(x, s->fire_t - tc);
      }
    }
    score_repress(x, s);
  }
}

int main(void) {
  const char *e;
  if ((e = getenv("ECHO"))) ECHO = atoi(e);
  if ((e = getenv("COUPLE"))) COUPLE = atof(e);
  if ((e = getenv("SOFT"))) SOFT = atof(e);
  if ((e = getenv("DT"))) DT = (uint32_t)atoi(e);
  if ((e = getenv("LAG"))) LAGMAX = atof(e);
  if ((e = getenv("TRACE"))) TRACE = atoi(e);
  int seeds = (e = getenv("SEEDS")) ? atoi(e) : 6;
  int actions = (e = getenv("ACTIONS")) ? atoi(e) : 3000;
  memset(nb, SOUL_NB_NONE, sizeof nb);
  soul_nb_build(nb, NK, X4, W4, ROW, 1);
  soul_nb_build_reach(enb, NK, X4, W4, ROW, 1, SOUL_ECHO_REACH);
  for (int s = 0; s < seeds; s++) run_seed(s, actions);
  printf("echo=%d window=%ums depth=%u early=%d sticky=%d couple=%.2f soft=%.2f lag<=%.0fms dt=%uus\n",
         ECHO, SOUL_ECHO_US / 1000u, (unsigned)SOUL_ECHO_DEPTH, SOUL_ECHO_EARLY, SOUL_ECHO_STICKY,
         COUPLE, SOFT, LAGMAX, DT);
  for (int t = 0; t < T_N; t++) {
    stat_t *x = &ST[t];
    printf("  %-6s n=%6ld fired %6.2f%%", TN[t], x->n, x->n ? 100.0 * x->fired / x->n : 0);
    if (t == T_PRESS || t == T_SOFT) {
      qsort(x->d, (size_t)x->dn, sizeof(double), cmpd);
      printf("  missed %5.2f%%  delay mean %5.2f p50 %5.2f p95 %6.2f max %6.1f ms",
             x->n ? 100.0 * (x->n - x->fired) / x->n : 0, x->dn ? x->dsum / x->dn : 0,
             x->dn ? x->d[x->dn / 2] : 0, x->dn ? x->d[(long)(x->dn * 0.95)] : 0,
             x->dn ? x->d[x->dn - 1] : 0);
    }
    printf("  extra %ld", x->extra);
    if (x->planned)
      printf("  re-press missed %ld/%ld (after first hit %ld/%ld)",
             x->lost, x->planned, x->lost_after_hit, x->first_hits);
    putchar('\n');
  }
  printf("  caught %u passed %u retries %u\n", echo.caught, echo.passed, echo.retries);
  return 0;
}
