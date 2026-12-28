/* Checks of fw/include/matrix_filter2.h against the filter it replaces
 * (matrix.c matrix_spike_gate + matrix_filter with the Soul AT32 constants:
 * 1/8 a scan, 3/4 once 64 counts behind). make -C core test-filter2 */
#include "../fw/include/matrix_filter2.h"
#include <math.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>

static int checks, failed;
#define CHECK(c, ...)                                                          \
  do {                                                                         \
    checks++;                                                                  \
    if (!(c)) {                                                                \
      failed++;                                                                \
      printf("FAIL line %d: ", __LINE__);                                      \
      printf(__VA_ARGS__);                                                     \
      printf("\n");                                                            \
    }                                                                          \
  } while (0)

typedef struct { int32_t acc, p1, p2; } old_t;
static void old_seed(old_t *o, int32_t raw) { o->acc = raw * 16; o->p1 = o->p2 = raw; }
static int32_t old_step(old_t *o, int32_t raw) {
  const int32_t p1 = o->p1, p2 = o->p2, off = raw - (2 * p1 - p2);
  o->p2 = p1; o->p1 = raw;
  if (off > 16 || off < -16) {
    const int32_t lo = p1 < p2 ? p1 : p2, hi = p1 < p2 ? p2 : p1;
    raw = raw < lo ? lo : raw > hi ? hi : raw;
  }
  const int32_t err = raw * 16 - o->acc, mag = err < 0 ? -err : err;
  const int32_t step = mag >= 64 * 16 ? mag - (mag >> 2) : (mag + 7) >> 3;
  o->acc += err < 0 ? -step : step;
  return o->acc;
}
typedef struct { mf2_key_t k; uint16_t f; } new_t;
static void new_seed(new_t *n, int32_t raw, uint8_t calm) { mf2_seed(&n->k, &n->f, (uint32_t)raw); n->k.calm = calm; }
static const uint16_t rest_at = 1400;
static const uint8_t floor_at = 12;
/* As matrix.c does it: the short way first. It has to be the same thing as
 * the whole one, or change nothing */
static int32_t both(new_t *n, uint32_t raw16, int32_t calm, int32_t shift, int32_t least) {
  new_t a = *n, b = *n; int32_t ra = 0;
  const bool did = mf2_rest(&a.k, &a.f, raw16, calm, shift, &ra);
  const int32_t rb = mf2_step(&b.k, &b.f, raw16, calm, shift, &rest_at, &floor_at, least);
  const new_t *const want = did ? &b : n;
  if (a.k.last != want->k.last || a.k.trend != want->k.trend || a.k.frac != want->k.frac || a.k.lead != want->k.lead ||
      a.f != want->f || (did && ra != rb))
    CHECK(false, "mf2_rest is not mf2_step: calm %d shift %d", calm, shift);
  *n = b;
  return rb;
}
static int32_t new_step(new_t *n, int32_t raw16, int32_t least) {
  (void)both(n, (uint32_t)raw16, n->k.calm, 0, least);
  return n->f * 16 + n->k.frac;
}

static uint64_t rs = 88172645463325252ull;
static double urand(void) { rs ^= rs << 13; rs ^= rs >> 7; rs ^= rs << 17; return (double)(rs >> 11) / 9007199254740992.0; }
static double gauss(void) { return sqrt(-2 * log(urand() + 1e-300)) * cos(2 * 3.14159265358979 * urand()); }
static double mj(double x) { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (10 - 15 * x + 6 * x * x); }

int main(void) {
  static const int scan[] = {200, 238, 419, 769};
  for (int si = 0; si < 4; si++) {
    const int32_t c = MF2_LEAST(scan[si]);
    CHECK(c < 127 && MF2_SPIKE(c) <= 16 * 16, "constants at %d us", scan[si]);
    new_t n; old_t o;

    /* It arrives exactly at its input, from both sides, and stays */
    for (int from = 0; from <= 4095; from += 455)
      for (int to = 0; to <= 4095; to += 315) {
        new_seed(&n, from, (uint8_t)c);
        for (int i = 0; i < 200; i++) new_step(&n, to * 16, c);
        CHECK(n.f == to && n.k.frac == 0, "%d -> %d ends at %d.%d", from, to, n.f, n.k.frac);
      }

    /* Never outside the readings, no overflow (the sanitizers), any input,
     * any level; the return value is what soul_scan_key adds back */
    new_seed(&n, 2048, (uint8_t)c);
    for (int i = 0; i < 400000; i++) {
      static int32_t raw = 32768;
      const double u = urand();
      if (u < 0.02) raw = u < 0.005 ? 0 : u < 0.01 ? 65520 : (int32_t)(urand() * 65520);
      else { raw += (int32_t)((urand() - 0.5) * 600); raw = raw < 0 ? 0 : raw > 65520 ? 65520 : raw; }
      const int32_t before = n.f * 16 + n.k.frac - n.k.lead;
      const uint32_t last = n.k.last;
      const int32_t calm = (int32_t)(c / 2 + urand() * (255 - c / 2));
      const int32_t ret = both(&n, (uint32_t)raw, calm, urand() < 0.7 ? 0 : (int32_t)(urand() * 300), c);
      const int32_t a = n.f * 16 + n.k.frac, p1 = (int32_t)(last & 0xFFFF), p2 = (int32_t)(last >> 16);
      int32_t lo = raw < p1 ? raw : p1, hi = raw > p1 ? raw : p1;
      lo = p2 < lo ? p2 : lo; hi = p2 > hi ? p2 : hi; lo = before < lo ? before : lo; hi = before > hi ? before : hi;
      if (a < lo || a > hi || n.k.frac < -8 || n.k.frac > 7) { CHECK(false, "out of its readings: %d not in %d..%d", a, lo, hi); break; }
      const int32_t r = n.f + ret; /* the reading let through */
      if (r < lo >> 4 || r > hi >> 4) { CHECK(false, "return value %d", ret); break; }
    }
    CHECK(true, "-");

    /* One wild reading moves it by no more than it moved the old one */
    for (int amp = -2000; amp <= 2000; amp += 1) {
      new_seed(&n, 2048, (uint8_t)c); old_seed(&o, 2048);
      int mn = 0, mo = 0;
      for (int i = 0; i < 40; i++) {
        const int raw = i == 5 ? 2048 + amp : 2048;
        const int a = abs(new_step(&n, raw * 16, c) - 32768), b = abs(old_step(&o, raw) - 32768);
        mn = a > mn ? a : mn; mo = b > mo ? b : mo;
      }
      if (mn > mo) { CHECK(false, "spike %d: %d/16 counts, old %d/16", amp, mn, mo); break; }
    }
    CHECK(true, "-");

    /* A clean stroke, 1 count/ms to a slam: closer than the old filter,
     * never past the stop. The same with the level of a live reading */
    for (double top = 1; top < 6000; top *= 1.2) { /* top speed, counts per ms */
      new_seed(&n, 1400, (uint8_t)c); old_seed(&o, 1400);
      const double dur = 1.875 * 700 / top; double en = 0, eo = 0; bool over = false;
      for (int i = 0; i < (int)((dur + 30) * 1000 / scan[si]); i++) {
        const int raw = (int)floor(1400 + 700 * mj(i * scan[si] / 1000.0 / dur) + 0.5);
        const int32_t a = new_step(&n, raw * 16, c), b = old_step(&o, raw);
        en += abs(raw * 16 - a); eo += abs(raw * 16 - b);
        over |= a > 2100 * 16;
      }
      CHECK(en <= eo, "stroke of %.0f counts/ms: new %.0f, old %.0f behind", top, en, eo);
      CHECK(!over, "past the stop");
    }

    /* At rest: with the level from the boot calibration, as quiet as the old
     * one at any noise, and the opening never makes a wrong move of its own */
    static const double sd[] = {0.6, 1.2, 2.5, 5, 12};
    for (int s = 0; s < 10; s++) { /* 5..9: the level from soul_noise_sd10 */
      new_seed(&n, 1400, MF2_CALM_OFF); old_seed(&o, 1400);
      const int half = 500000 / scan[si]; uint32_t peak = 0; double sn = 0, so = 0; int mn = 0, mo = 0;
      const int N = 400000;
      for (int i = 0; i < half + N; i++) {
        const int raw = (int)floor(1400 + sd[s % 5] * gauss() + 0.5);
        const int32_t a = new_step(&n, raw * 16, c) - 22400, b = old_step(&o, raw) - 22400;
        if (i >= 16 && i < half) { const uint32_t t = (uint32_t)abs(n.k.trend); peak = t > peak ? t : peak; }
        if (i == half) n.k.calm = s < 5 ? mf2_calm_boot(peak, c) : mf2_calm_noise((uint32_t)(sqrt(sd[s % 5] * sd[s % 5] + 0.083) * 10), c);
        if (i > half) { sn += a * a; so += b * b; mn = abs(a) > mn ? abs(a) : mn; mo = abs(b) > mo ? abs(b) : mo; }
      }
      CHECK(sn <= so * 1.02, "noise %.1f: rms %.2f, old %.2f (1/16 counts)", sd[s % 5], sqrt(sn / N), sqrt(so / N));
      CHECK(mn <= mo + 16, "noise %.1f: largest %d, old %d (1/16 counts)", sd[s % 5], mn, mo);
      printf("%4d us, noise sd %.1f: rest rms %.2f counts (old %.2f), largest %.1f (old %.1f), level %d/16\n", scan[si], sd[s % 5],
             sqrt(sn / N) / 16, sqrt(so / N) / 16, mn / 16.0, mo / 16.0, n.k.calm);
    }
  }
  /* At a steady speed nothing is left of the lag: it reads what the key reads
   * (0.5 counts a reading and more, either way), with noise too on average */
  for (int live = 0; live < 2; live++)
    for (double v = 0.5; v < 60; v *= 1.5)
      for (int dir = -1; dir <= 1; dir += 2) {
        new_t n; new_seed(&n, 2000, (uint8_t)(live ? mf2_calm_live(MF2_LEAST_FAST) : MF2_LEAST_FAST));
        double lag = 0, big = 0; int m = 0;
        for (int i = 0; i < 1500 / v; i++) {
          const double x = 2000 * 16 + dir * floor(v * 16 * i);
          const int32_t a = new_step(&n, (int32_t)x, MF2_LEAST_FAST);
          if (i >= 14) lag += dir * (x - a), m++, big = dir * (x - a) > big ? dir * (x - a) : big;
        }
        CHECK(!m || big <= (v < 0.7 && !live ? 80 : 16), "%.1f counts a reading: %.1f/16 counts behind, at most %.1f", v, lag / m, big);
      }
  /* A stop, with noise: what it passes the stop by is noise, not speed */
  for (double v = 1; v < 60; v *= 2) {
    double top = 0, quiet = 0; const int N = 3000;
    for (int j = 0; j < N; j++) {
      new_t n; new_seed(&n, 2000, MF2_LEAST_FAST);
      double hi = 0, hq = 0;
      for (int i = 0; i < 200; i++) {
        double x = 2000 + v * i; if (x > 2300) x = 2300; if (v < 3 && x > 2100) x = 2100;
        const double at = v < 3 ? 2100 : 2300; const int stop = (int)((at - 2000) / v);
        const double y = new_step(&n, (int32_t)floor(x + 1.2 * gauss() + 0.5) * 16, MF2_LEAST_FAST) - at * 16;
        if (i > stop && i <= stop + 20) hi = y > hi ? y : hi;
        if (i > stop + 60 && i <= stop + 80) hq = y > hq ? y : hq;
      }
      top += hi / N; quiet += hq / N;
    }
    printf("stop from %.0f counts a reading: %.2f counts past it, %.2f of them noise at rest\n", v, top / 16, quiet / 16);
    CHECK(top < 3 * 16, "%.0f counts a reading: %.2f past the stop", v, top / 16);
  }
  /* With the level off it is the old filter, reading for reading */
  {
    new_t n; old_t o; int32_t raw = 2000, worst = 0;
    new_seed(&n, raw, MF2_CALM_OFF); old_seed(&o, raw);
    for (int i = 0; i < 300000; i++) {
      raw += (int32_t)((urand() - 0.5) * (i % 1000 < 100 ? 300 : 12));
      raw = raw < 0 ? 0 : raw > 4095 ? 4095 : raw;
      const int32_t a = new_step(&n, raw * 16, MF2_LEAST_FAST), b = old_step(&o, raw);
      worst = abs(a - b) > worst ? abs(a - b) : worst;
    }
    CHECK(worst == 0, "level off: up to %d/16 counts from the old filter", worst);
  }
  /* The key's level */
  const int32_t c = MF2_LEAST(238);
  CHECK(mf2_calm_boot(0, c) == (uint8_t)c && mf2_calm_boot(128, c) > 127, "boot level");
  CHECK(mf2_calm_noise(10, c) == (uint8_t)c && mf2_calm_noise(60, c) == MF2_CALM_OFF && mf2_calm_live(MF2_CALM_OFF) == MF2_CALM_OFF, "noise level");
  printf("%d checks, %d failed\n", checks, failed);
  return failed != 0;
}
