/* Rapid Trigger + benchmark (round 10).
 *
 * How much sooner does a held key let go, and how often does it let go when it
 * should not? One finger on one key, as a small physical model:
 *
 *   muscle force -> finger bone (mass) -> fingertip pad (a spring that gets
 *   stiffer as it is squashed, with damping) -> key cap and stem (mass) ->
 *   switch spring, the top stop, and a floor that gives a little
 *
 * A let-go is the muscle force falling from the hold force to a small lift
 * force over T ms. While the finger still pushes harder than the spring, the
 * stem stays on the floor and only the floor's squash eases: that is the wait
 * Rapid Trigger cannot see.
 *
 * The same readings (libhmk's travel curve, noise on every reading) go to:
 *   A  Soul as it is: the real intent_step_rt with Rapid Trigger and the hold
 *      guard (soul_core.c)
 *   B  plain Rapid Trigger, no hold guard, travel cut off at the calibrated
 *      bottom (what other keyboards do, without their bottom dead zone)
 *   C  A with Rapid Trigger +, both rules (soul_rtp.c), learning from
 *      nothing
 *   D  A with rule 1 only (off the floor)
 *
 * EVERYTHING HERE IS A MODEL. The finger masses, the pad, how fast a finger
 * takes its force off, how hard a key is held and how much a hold wanders are
 * guesses; the floor's give is the open question a real keyboard must answer
 * (it is the first column of the table). Read the numbers as "what size, if".
 *
 * Env: GIVE=um per N (one value; default: the list), HOLD=N, NOISE=counts
 * (1.5), SPAN=counts from rest to the floor (700), READ=us between readings
 * (250), RT=units (6 = 0.1 mm), CYCLES (200), WARM (40), SEED, MODE=letgo |
 * holds | learn | all, TRACE=1 prints one let-go. GIVES=1,3,10 (um per N, a
 * list), REL=10,30 (the let-go takes this long, ms: from, to), BUMP=counts and
 * BUMPS=a second (the reading shifts by up to BUMP counts for 30 to 300 ms,
 * as when a neighbouring key is played or the finger rolls: not pressure).
 * Build and run: make -C core bench-pressure
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../soul_core.h"
#include "../soul_rtp.h"
#include "distance_lut.h"

/* ---------- random ---------- */
static uint64_t rs = 88172645463325252ull;
static double uni(void) {
  rs ^= rs << 13, rs ^= rs >> 7, rs ^= rs << 17;
  return (double)(rs >> 11) / 9007199254740992.0;
}
static double gauss(void) {
  const double u = uni() + 1e-12, v = uni();
  return sqrt(-2 * log(u)) * cos(6.283185307179586 * v);
}

/* ---------- the key and the finger ---------- */
static double GIVE = 30e-6;      /* floor: m per N */
static const double MF = 0.012;  /* finger, as the fingertip feels it, kg */
static const double MS = 0.0025; /* cap and stem, kg */
static const double PAD_A = 0.0025, PAD_B = 3000, PAD_C = 6; /* 1 N at 2 mm, 3 N/mm there */
static const double F0 = 0.35, KS = 50; /* spring: 0.35 N at the top, 0.55 N at 4 mm */
static const double L = 0.004;
static const double KTOP = 3e5, CTOP = 30;
static const double DT = 2e-6;

typedef struct {
  double xf, vf, xs, vs;
} world_t;

static void world_reset(world_t *w, double frest) {
  memset(w, 0, sizeof(*w));
  w->xf = log(frest / PAD_A + 1) / PAD_B;
}

static void world_step(world_t *w, double fm) {
  const double kb = 1.0 / GIVE, cb = 2 * 0.25 * sqrt(kb * MS);
  const double delta = w->xf - w->xs;
  double fp = 0;
  if (delta > 0) {
    fp = PAD_A * (exp(PAD_B * delta) - 1) + PAD_C * (w->vf - w->vs);
    if (fp < 0)
      fp = 0;
  }
  const double fs = F0 + KS * w->xs;
  double ffl = 0, ftop = 0;
  if (w->xs > L) {
    ffl = kb * (w->xs - L) + cb * w->vs;
    if (ffl < 0)
      ffl = 0;
  }
  if (w->xs < 0) {
    ftop = KTOP * -w->xs - CTOP * w->vs;
    if (ftop < 0)
      ftop = 0;
  }
  w->vs += (fp - fs - ffl + ftop) / MS * DT;
  w->xs += w->vs * DT;
  w->vf += (fm - fp) / MF * DT;
  w->xf += w->vf * DT;
  if (w->xf < -0.004) /* the finger hovers 4 mm over the cap */
    w->xf = -0.004, w->vf = 0;
}

/* ---------- the sensor ---------- */
static double REST = 2000, SPAN = 700, NOISE = 1.5, BOT;
static double counts_at(double x) {
  const double a = 0.0083, d = 255.0 * x / L;
  const double n = (exp(d * log(1 + 1024 * a) / 255.0) - 1) / a;
  return REST + n * SPAN / 1024.0;
}
static uint8_t dist_of(double adc) {
  double n = (adc - REST) * 1023.0 / (BOT - REST);
  n = n < 0 ? 0 : n > 1023 ? 1023 : n;
  return distance_lut[(int)(n + 0.5)];
}

/* ---------- the four rules ---------- */
static int RT = 6;
typedef struct {
  intent_state_t st;
  bool a;
  /* plain Rapid Trigger */
  bool b;
  uint8_t ext;
  /* overlays */
  rtp_slot_t tc, td;
  bool c, d;
  double last;
  int wrongs;
  uint8_t wrongs_seen;
} rules_t;

static void rules_reset(rules_t *r) {
  memset(r, 0, sizeof(*r));
  rtp_forget(&r->tc);
  rtp_forget(&r->td);
}

static void rules_feed(rules_t *r, double adc, uint32_t now_us) {
  static const soul_key_t key = {.flags = SOUL_KEY_INTENT | SOUL_KEY_PRINT,
                                 .it_speed = 6, .it_point = 8, .it_lift = 8};
  const double f = r->last ? (adc + r->last) / 2 : adc; /* a light filter */
  r->last = adc;
  const uint8_t dist = dist_of(f);
  r->st.adc = (uint16_t)(f + 0.5);
  r->st.rt_guard = 5;
  r->a = intent_step_rt(&r->st, &key, 32, (uint8_t)RT, (uint8_t)RT, true, dist,
                        dist, now_us, false);
  if (!r->b) {
    if (r->ext == 0 ? dist >= 32 : dist >= r->ext + RT)
      r->b = true, r->ext = dist;
    else if (dist < r->ext)
      r->ext = dist;
    if (dist < 4)
      r->ext = 0;
  } else {
    if (dist > r->ext)
      r->ext = dist;
    if (dist + RT <= r->ext || dist < 4)
      r->b = false, r->ext = dist < 4 ? 0 : dist;
  }
  const bool bottom = dist >= 255 - 2 * SOUL_HOLD_BOTTOM;
  r->c = rtp_step(&r->tc, (uint16_t)adc, r->a, bottom,
                  RTP_LIVE_FLOOR | RTP_LIVE_PRESSURE, false, now_us);
  if (getenv("WRONGS") && r->tc.wrongs != r->wrongs_seen)
    printf("    wrong at %.1f ms: fired %.1f ms before, held %.2f seat %.2f squash %d noise %d spread %d step %d lead %d score %d\n",
           now_us / 1e3, (uint16_t)((uint16_t)(now_us >> 8) - r->tc.fire) * 0.256, r->tc.held / 16.0,
           r->tc.seat / 16.0, r->tc.squash, r->tc.noise, r->tc.spread, r->tc.step, r->tc.lead, r->tc.score);
  r->wrongs += (uint8_t)(r->tc.wrongs - r->wrongs_seen);
  r->wrongs_seen = r->tc.wrongs;
  r->d = rtp_step(&r->td, (uint16_t)adc, r->a, bottom, RTP_LIVE_FLOOR, false,
                  now_us);
}

/* ---------- a run ---------- */
static double READ = 250e-6;
static double REL0 = 0.030, REL1 = 0.080; /* a let-go takes this long, s */
/* A shift of the reading that is no pressure (a neighbour's magnet, the plate
 * bending, the finger rolling on the cap) */
static double BUMP, BUMPS = 0.5, bump, bump_to, bump_until;
static double PINK, oct[8];
static uint32_t oct_at;
static world_t w;
static rules_t r;
static double t_now; /* s */
static double next_read;
static int TRACE;

/* muscle force: a base level the script moves, times (1 + wander) */
static double f_from, f_to, f_t0, f_T; /* raised cosine from..to */
static double wander_cv, ou, trem_ph, dip, dip_to, dip_rate, dip_tau;
static double dip_until;
static double muscle(void) {
  double base;
  if (t_now <= f_t0)
    base = f_from;
  else if (t_now >= f_t0 + f_T)
    base = f_to;
  else
    base = f_to + (f_from - f_to) * (1 + cos(3.141592653589793 * (t_now - f_t0) / f_T)) / 2;
  if (base <= 0.56)
    return base;
  /* only the push over the spring's force wanders and dips */
  const double extra = base - 0.55;
  return 0.55 + extra * (1 - dip) * (1 + wander_cv * ou + 0.01 * sin(trem_ph));
}
static void move_to(double f, double T) {
  double base = t_now >= f_t0 + f_T ? f_to : f_from; /* (moves do not overlap) */
  f_from = base, f_to = f, f_t0 = t_now, f_T = T;
}

typedef struct {
  double a_up, b_up, c_up, d_up; /* first let-go after `mark`, s; <0 none */
  double seat, mm01;             /* stem leaves the floor, is 0.1 mm up */
  int a_n, b_n, c_n, d_n;        /* let-gos counted while watching a hold */
  double c_ms;                   /* ... and for how long C was up in all */
} obs_t;
static obs_t o;
static double mark = -1;
static bool watching;

static void run_for(double s) {
  const double end = t_now + s;
  const double k = exp(-DT / 0.15), q = sqrt(1 - k * k);
  int i = 0;
  while (t_now < end) {
    if ((i++ & 15) == 0) { /* wander: once every 32 us is plenty */
      const double k16 = pow(k, 16), q16 = sqrt(1 - k16 * k16);
      ou = ou * k16 + q16 * gauss();
      trem_ph += 6.283185307179586 * 10 * DT * 16;
      if (dip_rate > 0) {
        if (t_now > dip_until && uni() < dip_rate * DT * 16) {
          dip_to = 0.2 + 0.6 * uni();          /* loses 20 to 80% of the extra push */
          dip_tau = 0.015 + 0.06 * uni();      /* ... this fast (time constant) */
          dip_until = t_now + 0.08 + 0.3 * uni();
        }
        const double target = t_now < dip_until ? dip_to : 0;
        dip += (target - dip) * (DT * 16 / dip_tau);
      }
      (void)q;
    }
    world_step(&w, muscle());
    t_now += DT;
    if (mark >= 0) {
      if (o.seat < 0 && w.xs < L)
        o.seat = t_now - mark;
      if (o.mm01 < 0 && w.xs < L - 0.0001)
        o.mm01 = t_now - mark;
    }
    if (t_now >= next_read) {
      next_read += READ;
      const bool a0 = r.a, b0 = r.b, c0 = r.c, d0 = r.d;
      if (BUMP > 0) {
        if (t_now > bump_until + 0.05 && uni() < BUMPS * READ) {
          bump_to = BUMP * (2 * uni() - 1);
          bump_until = t_now + 0.03 + 0.27 * uni();
        }
        const double target = t_now < bump_until ? bump_to : 0;
        bump += (target - bump) * (READ / 0.002);
      }
      /* Slow noise (PINK, a share of NOISE): eight octaves, the quickest new
       * every 223 us, the slowest every 28 ms (as the PC pipeline's rig has
       * it, sa_live_test.c) */
      double slow = 0;
      if (PINK > 0) {
        const uint32_t step = (uint32_t)(t_now / 223e-6);
        while (oct_at != step) {
          oct_at++;
          if (step - oct_at > 512)
            oct_at = step - 512;
          oct[__builtin_ctz(oct_at | 128)] = gauss();
        }
        for (int i = 0; i < 8; i++)
          slow += oct[i];
        slow *= PINK * NOISE / sqrt(8);
      }
      const double adc =
          floor(counts_at(w.xs) + bump + slow + NOISE * gauss() + 0.5);
      rules_feed(&r, adc, (uint32_t)(t_now * 1e6));
      if (TRACE && mark >= 0 && t_now - mark > -0.01 && t_now - mark < 0.06 &&
          (int)((t_now - mark) / READ) % 4 == 0)
        printf("  %6.2f ms  x %.4f mm  adc %6.1f  A%d B%d C%d D%d  state %d held %.1f seat %.1f\n",
               (t_now - mark) * 1e3, w.xs * 1e3, adc, r.a, r.b, r.c, r.d,
               r.tc.state, r.tc.held / 16.0, r.tc.seat / 16.0);
      if (mark >= 0) {
        if (a0 && !r.a && o.a_up < 0) o.a_up = t_now - mark;
        if (b0 && !r.b && o.b_up < 0) o.b_up = t_now - mark;
        if (c0 && !r.c && o.c_up < 0) o.c_up = t_now - mark;
        if (d0 && !r.d && o.d_up < 0) o.d_up = t_now - mark;
      }
      if (watching) {
        o.a_n += a0 && !r.a, o.b_n += b0 && !r.b;
        o.c_n += c0 && !r.c, o.d_n += d0 && !r.d;
        if (!r.c)
          o.c_ms += READ * 1e3;
      }
    }
  }
}

static void obs_reset(void) {
  o = (obs_t){.a_up = -1, .b_up = -1, .c_up = -1, .d_up = -1, .seat = -1, .mm01 = -1};
}

/* One press, hold and let-go. Returns false if a rule missed the press */
static bool cycle(double hold_n, double hold_s, double rel_s) {
  move_to(hold_n, 0.030);
  run_for(0.060 + hold_s);
  if (!r.a) /* (plain Rapid Trigger may have bounced off a very soft floor) */
    return false;
  const bool b_held = r.b;
  obs_reset();
  mark = t_now;
  if (getenv("WRONGS"))
    printf("  let-go starts at %.1f ms (takes %.0f ms)\n", t_now * 1e3, rel_s * 1e3);
  move_to(-0.15, rel_s);
  run_for(rel_s + 0.060);
  mark = -1;
  if (!b_held)
    o.b_up = -1;
  move_to(0.15, 0.020);
  w.xf = w.xf < 0 ? 0 : w.xf; /* the finger comes back down on the cap */
  run_for(0.200);
  return true;
}

static int cmp(const void *a, const void *b) {
  const double x = *(const double *)a, y = *(const double *)b;
  return x < y ? -1 : x > y;
}
static double med(double *v, int n) {
  if (!n)
    return NAN;
  qsort(v, (size_t)n, sizeof(*v), cmp);
  return v[n / 2];
}

static void start(double give, double hold_n, uint32_t seed) {
  GIVE = give;
  rs = 88172645463325252ull ^ ((uint64_t)seed * 0x9E3779B97F4A7C15ull);
  world_reset(&w, 0.15);
  rules_reset(&r);
  t_now = 0, next_read = 0;
  f_from = f_to = 0.15, f_t0 = 0, f_T = 0.001;
  ou = 0, dip = 0, dip_until = 0, dip_rate = 0, dip_tau = 0.03;
  bump = 0, bump_to = 0, bump_until = 0;
  oct_at = 0;
  for (int i = 0; i < 8; i++)
    oct[i] = 0;
  /* The firmware's "bottom": where a 1.5 N hold reads (it learns it from
   * deep presses) */
  BOT = floor(counts_at(L + (1.5 - (F0 + KS * L)) * GIVE));
  (void)hold_n;
  run_for(0.3);
}

#define MAXC 2000
static double give_list[16] = {3, 10, 20, 30, 60, 100, 300};
static size_t n_gives = 7;
static void letgo_table(int warm, int cycles) {
  const double *const gives = give_list;
  static const double holds[] = {0.8, 1.2, 1.8, 2.5};
  const char *g1 = getenv("GIVE"), *h1 = getenv("HOLD");
  printf("\nLet-go, ms after the muscle starts to ease (median of %d let-gos, after %d to learn from).\n"
         "Let-go time T: %.0f to %.0f ms, hold force +-15%%, wander 6%%. RT %d units, noise %.1f, span %.0f, a reading every %.0f us.\n\n",
         cycles, warm, REL0 * 1e3, REL1 * 1e3, RT, NOISE, SPAN, READ * 1e6);
  printf("give  hold | stem   0.1mm | A Soul  B plain  D floor  C press. | C sooner than A / B | rule 2: on   fired  wrong  squash step\n");
  printf("um/N  N    | leaves up    | today   RT      rule 1   both     |                     |        after of %d   %%      counts\n", cycles);
  for (size_t gi = 0; gi < n_gives; gi++) {
    if (g1 && atof(g1) != gives[gi])
      continue;
    for (size_t hi = 0; hi < sizeof(holds) / sizeof(*holds); hi++) {
      if (h1 && atof(h1) != holds[hi])
        continue;
      start(gives[gi] * 1e-6, holds[hi], (uint32_t)(gi * 16 + hi + 1));
      wander_cv = 0.06;
      static double ta[MAXC], tb[MAXC], tc[MAXC], td[MAXC], ts[MAXC], tm[MAXC];
      int n = 0, nb = 0, on_after = -1, fired = 0;
      for (int c = 0; c < warm + cycles; c++) {
        const double hold_n = holds[hi] * (1 + 0.15 * gauss());
        const double hs = 0.25 + 0.6 * uni();
        const double rel = REL0 + (REL1 - REL0) * uni();
        const bool was_on = r.tc.flags & RTP_ON;
        const int w0 = r.wrongs;
        if (!cycle(hold_n < 0.62 ? 0.62 : hold_n, hs, rel))
          continue;
        if (!was_on && (r.tc.flags & RTP_ON) && on_after < 0)
          on_after = c + 1;
        (void)w0;
        if (c < warm || n >= MAXC)
          continue;
        if (o.a_up < 0 || o.c_up < 0 || o.d_up < 0)
          continue;
        if (o.b_up >= 0)
          tb[nb++] = o.b_up * 1e3;
        ta[n] = o.a_up * 1e3, tc[n] = o.c_up * 1e3;
        td[n] = o.d_up * 1e3, ts[n] = o.seat * 1e3, tm[n] = o.mm01 * 1e3;
        fired += o.c_up < o.seat;
        n++;
      }
      const double ma = med(ta, n), mb = med(tb, nb), mc = med(tc, n), md = med(td, n);
      char on[16];
      if (on_after < 0)
        snprintf(on, sizeof(on), "never");
      else
        snprintf(on, sizeof(on), "%d", on_after);
      printf("%4.0f  %.1f  | %5.1f  %5.1f | %5.1f   %5.1f   %5.1f    %5.1f    |  %5.1f  /  %5.1f     | %10s  %4d   %4.1f   %3u    %u\n",
             gives[gi], holds[hi], med(ts, n), med(tm, n), ma, mb, md, mc,
             ma - mc, mb - mc, on, fired,
             100.0 * r.wrongs / (double)(warm + cycles), r.tc.squash, r.tc.step);
    }
  }
}

/* Holds: nobody lets go. How often does each rule? */
static void holds_table(int warm) {
  static const double gives3[] = {10, 30, 100};
  const double *const gives = getenv("GIVES") ? give_list : gives3;
  static const struct {
    const char *name;
    double cv, dips; /* dips a second */
  } styles[] = {{"calm", 0.04, 0}, {"normal", 0.08, 0.1}, {"restless", 0.15, 0.3}};
  const char *g1 = getenv("GIVE");
  const int holds = getenv("HOLDS") ? atoi(getenv("HOLDS")) : 40;
  printf("\nHolding a key down, never letting go: %d holds of 5 s each (%.0f s), hold 1.5 N +-15%%.\n"
         "calm: wander 4%%. normal: 8%%, a dip of 20-80%% of the extra push every 10 s.\n"
         "restless: 15%%, a dip every 3 s. Let-gos that should not be, in all:\n\n",
         holds, holds * 5.0);
  printf("give  hold style | A Soul  B plain  D floor  C press. | C: time up in all, taken back by itself | step after\n");
  for (size_t gi = 0; gi < (getenv("GIVES") ? n_gives : 3); gi++) {
    if (g1 && atof(g1) != gives[gi])
      continue;
    for (size_t si = 0; si < 3; si++) {
      start(gives[gi] * 1e-6, 1.5, (uint32_t)(100 + gi * 8 + si));
      wander_cv = 0.06;
      for (int c = 0; c < warm; c++)
        cycle(1.5 * (1 + 0.15 * gauss()), 0.25 + 0.6 * uni(), REL0 + (REL1 - REL0) * uni());
      wander_cv = styles[si].cv;
      obs_reset();
      const int w0 = r.wrongs;
      for (int h = 0; h < holds; h++) {
        move_to(1.5 * (1 + 0.15 * gauss()), 0.030);
        run_for(0.3);
        dip_rate = styles[si].dips;
        watching = true;
        if (getenv("WRONGS"))
          printf("  hold starts\n");
        run_for(5.0);
        if (getenv("WRONGS"))
          printf("  hold ends\n");
        watching = false;
        dip_rate = 0, dip = 0, dip_until = 0;
        move_to(-0.15, 0.05);
        run_for(0.11);
        move_to(0.15, 0.020);
        w.xf = w.xf < 0 ? 0 : w.xf;
        run_for(0.2);
      }
      printf("%4.0f  %-10s | %4d    %4d     %4d     %4d     | %7.1f ms, %d                          | %u%s\n",
             gives[gi], styles[si].name, o.a_n, o.b_n, o.d_n, o.c_n, o.c_ms,
             r.wrongs - w0, r.tc.step, r.tc.flags & RTP_ON ? "" : " (off)");
    }
  }
}

int main(void) {
  const char *mode = getenv("MODE") ? getenv("MODE") : "all";
  if (getenv("NOISE")) NOISE = atof(getenv("NOISE"));
  if (getenv("SPAN")) SPAN = atof(getenv("SPAN"));
  if (getenv("READ")) READ = atof(getenv("READ")) * 1e-6;
  if (getenv("RT")) RT = atoi(getenv("RT"));
  if (getenv("BUMP")) BUMP = atof(getenv("BUMP"));
  if (getenv("BUMPS")) BUMPS = atof(getenv("BUMPS"));
  if (getenv("PINK")) PINK = atof(getenv("PINK"));
  if (getenv("REL")) {
    sscanf(getenv("REL"), "%lf,%lf", &REL0, &REL1);
    REL0 *= 1e-3, REL1 *= 1e-3;
  }
  if (getenv("GIVES")) {
    n_gives = 0;
    for (const char *p = getenv("GIVES"); *p && n_gives < 16;) {
      give_list[n_gives++] = atof(p);
      while (*p && *p != ',')
        p++;
      if (*p)
        p++;
    }
  }
  TRACE = getenv("TRACE") != NULL;
  const int cycles = getenv("CYCLES") ? atoi(getenv("CYCLES")) : 200;
  const int warm = getenv("WARM") ? atoi(getenv("WARM")) : 40;
  if (!strcmp(mode, "all") || !strcmp(mode, "letgo"))
    letgo_table(warm, cycles);
  if (!strcmp(mode, "all") || !strcmp(mode, "holds"))
    holds_table(warm);
  return 0;
}
