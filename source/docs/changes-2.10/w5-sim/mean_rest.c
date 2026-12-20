// W5 (2.10) sensor sim: the MAD68 matrix pipeline at rest, 2.09 vs 2.10.
// Based on research/swarm-2026-12-19/sensors-sim/sim.c (same noise model,
// spike gate and filter), with the 2.10 rest and gate as built in
// fw/src/matrix.c: rest at the idle mean (still 100 ms windows: the average
// of the first 16, then 1/16 per window, ready after 10), the spread around
// it the same way (and raised by noisy idle windows), gate = max(2 counts,
// 5.5 x the spread's sigma, 5.5 x 0.6 x the raw sigma). Before it is ready:
// the low-edge rest and the item-1 noise floor (2 x calibration band + 1).
//
// cc -O2 -o mean_rest mean_rest.c -lm && ./mean_rest [minutes] [keys]
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
static uint64_t s = 88172645463325252ULL;
static double ur(void) { s ^= s << 13; s ^= s >> 7; s ^= s << 17; return (s >> 11) * (1.0 / 9007199254740992.0); }
static double gn(void) { double u = ur(), v = ur(); if (u < 1e-300) u = 1e-300; return sqrt(-2 * log(u)) * cos(6.283185307 * v); }
#define FR 1550.0
#define WIN 155 // frames per 100 ms window
typedef struct { int32_t acc; int p1, p2; } filt;
static int spike(filt *f, int raw) { int p1 = f->p1, p2 = f->p2; f->p2 = p1; f->p1 = raw; int off = raw - (2 * p1 - p2); if (off <= 16 && off >= -16) return raw; int lo = p1 < p2 ? p1 : p2, hi = p1 > p2 ? p1 : p2; return raw < lo ? lo : raw > hi ? hi : raw; }
static void ema(filt *f, int raw) { int32_t err = (raw << 4) - f->acc; uint32_t mag = err < 0 ? -err : err; uint32_t st = mag >= 24u << 4 ? mag - (mag >> 2) : (mag + 1) >> 1; f->acc += err < 0 ? -(int)st : (int)st; }
static int reading(double mean, double sig) { double sm = 0; for (int i = 0; i < 3; i++) sm += (double)lround(mean + sig * gn()); return (int)floor(sm / 3 + 0.5); }

typedef struct {
  double old_max;  // 2.09: deepest excursion above its low-edge rest (counts)
  double old_off;  // true mean - 2.09 rest at the end
  int old_gate;    // item 1 alone: noise floor above the low edge
  int item1_over;  // frames over the item-1 gate before 2.10 is ready
  int new_gate16;  // 2.10 gate x16 above the mean (largest seen)
  double new_off;  // true mean - 2.10 mean at the end
  int new_over;    // 2.10: frames over the gate once ready (would read > 0)
  double new_max;  // deepest excursion over mean16 (counts)
  double ready_s;
} res_t;

// sig2/at: the noise per sample becomes sig2 after `at` s (a moving lighting
// effect switched on); noisy_windows 0 = the spread only from still windows
static res_t run(double sig, double secs, double drift, double sig2, double at, int noisy_windows) {
  res_t r = {0};
  const double mean = 2000;
  filt f; int r0 = reading(mean, sig); f.acc = r0 << 4; f.p1 = f.p2 = r0;
  int rest = 4095, wmax = 0;
  for (int k = 0; k < (int)(0.5 * FR); k++) {
    ema(&f, spike(&f, reading(mean, sig)));
    int y = (f.acc + 8) >> 4;
    if (k >= 16 && y < rest) rest = y;
    if (k >= 16 && y > wmax) wmax = y;
  }
  int floor_ = 2 * (wmax - rest) + 1; if (floor_ > 32) floor_ = 32;
  const int boot = rest;
  int rest_o = rest, still_o = 0;          // 2.09 low-edge tracking
  int mean16 = 0, n = 0, gate16 = 0, still = 0; uint32_t msq = 0;
  double rs1 = 0, rs2 = 0; long rn = 0;    // soul_noise: raw sigma, first 42 s
  const long N = (long)(secs * FR);
  int lo = 1 << 30, hi = -1, wn = 0, wref = 0; int32_t wsum = 0; uint32_t wsq = 0;
  r.old_max = -1e9; r.new_max = -1e9;
  for (long k = 0; k < N; k++) {
    const double m = mean + drift * ((double)k / N);
    const double sg = (sig2 > 0 && k > at * FR) ? sig2 : sig;
    const int raw = reading(m, sg);
    if (rn < 65535) { rs1 += raw; rs2 += (double)raw * raw; rn++; }
    ema(&f, spike(&f, raw));
    const int y = (f.acc + 8) >> 4;
    if (k > 2 * FR && y - rest_o > r.old_max) r.old_max = y - rest_o;
    if (!gate16 && y > rest + floor_) r.item1_over++;
    if (gate16) {
      if (f.acc > mean16 + gate16) r.new_over++;
      const double ex = (f.acc - mean16) / 16.0;
      if (ex > r.new_max) r.new_max = ex;
    }
    if (wn == 0) wref = y;
    int32_t d = f.acc - wref * 16; if (d > 1024) d = 1024; if (d < -1024) d = -1024;
    wsum += d; wsq += (uint32_t)(d * d); wn++;
    if (y < lo) lo = y;
    if (y > hi) hi = y;
    if ((k + 1) % WIN) continue;
    // end of a window
    const int md = wsum / wn, wm = wref * 16 + md;
    const uint32_t e2 = wsq / wn, mm = (uint32_t)(md * md), var = e2 > mm ? e2 - mm : 0;
    // 2.09
    if (hi - lo <= 6 && hi - rest_o < 8) {
      if (++still_o >= 2) {
        if (lo > rest_o + 2) { if (rest_o < boot + 10) rest_o++; }
        else if (hi < rest_o) { int st = (rest_o - hi) >> 2; rest_o -= st < 1 ? 1 : st; }
      }
    } else still_o = 0;
    // 2.10
    int update_gate = 0;
    if (hi - lo <= 6 && hi - rest < 8) {
      if (++still >= 2) {
        const int c = n; int mv = c ? mean16 : wm; int div = c < 16 ? c + 1 : 16;
        if (c >= 10 && hi * 16 < mv) div = 4;
        const int gap = wm - mv; int st = gap / div; if (!st && gap) st = gap > 0 ? 1 : -1; mv += st;
        if (mv > (boot + 10) * 16) mv = (boot + 10) * 16;
        mean16 = mv;
        const int off = wm - mv; const uint32_t v = var + (uint32_t)(off * off);
        const uint32_t dv = c < 16 ? c + 1 : 16;
        msq = v >= msq ? msq + (v - msq) / dv : msq - (msq - v) / dv;
        if (n < 255) n++;
        if (n >= 10) update_gate = 1;
        else if (lo > rest + 2) { if (rest < boot + 10) rest++; }
        else if (hi < rest) { int stp = (rest - hi) >> 2; rest -= stp < 1 ? 1 : stp; }
      }
    } else {
      still = 0;
      const int band = 2 * gate16 + 16;
      if (noisy_windows && gate16 && hi - lo > 6 && hi * 16 <= mean16 + band && lo * 16 + band >= mean16) {
        const int off = wm - mean16; const uint32_t v = var + (uint32_t)(off * off);
        if (v > msq) { msq += (v - msq + 3) / 4; update_gate = 1; }
      }
    }
    if (update_gate) {
      uint32_t g = ((uint32_t)sqrt((double)msq) * 55 + 9) / 10;
      const double rsd = rn > 1 ? sqrt(rs2 / rn - (rs1 / rn) * (rs1 / rn)) : 0;
      const uint32_t graw = ((uint32_t)(rsd * 10) * 96u * 55u + 999u) / 1000u;
      if (graw > g) g = graw;
      if (g < 32) g = 32;
      if (g > 512) g = 512;
      if (!gate16) r.ready_s = k / FR;
      gate16 = (int)g;
      if ((int)g > r.new_gate16) r.new_gate16 = (int)g;
      rest = (mean16 + 8) >> 4;
    }
    lo = 1 << 30; hi = -1; wsum = 0; wsq = 0; wn = 0;
  }
  r.old_off = mean + drift - rest_o;
  r.old_gate = floor_;
  r.new_off = mean + drift - mean16 / 16.0;
  return r;
}

int main(int argc, char **argv) {
  const double mins = argc > 1 ? atof(argv[1]) : 10;
  const int keys = argc > 2 ? atoi(argv[2]) : 12;
  const double CPM = 50.0; // counts per mm near the top of the travel
  struct { double sig, drift, sig2, at; int noisy; const char *name; } V[] = {
      {0.6, 0, 0, 0, 1, "very quiet key (0.6 counts per sample)"},
      {1.2, 0, 0, 0, 1, "quiet key (1.2 per sample: filtered sigma 0.45, as the MAD60 measured)"},
      {2.0, 0, 0, 0, 1, "noisy key (2.0 per sample)"},
      {1.2, 4, 0, 0, 1, "quiet key + 4 counts of slow drift"},
      {1.2, 0, 4.5, 20, 1, "quiet key, then a moving lighting effect after 20 s (raw sigma 2.6, MAD60 PA7)"},
      {1.2, 0, 4.5, 20, 0, "  the same if the gate kept what it measured at rest (no noisy-window rise)"},
  };
  printf("%d keys x %.1f min each, 1.55 kHz scan, %g counts/mm near the top (0.1 mm = 5 counts)\n", keys, mins, CPM);
  for (unsigned v = 0; v < sizeof V / sizeof V[0]; v++) {
    double old_max = 0, old_off = 0, newg_max = 0, newg = 0, new_off = 0, new_max = -99, ready = 0;
    int old_gate = 0, i1_over = 0, new_over = 0;
    for (int k = 0; k < keys; k++) {
      const res_t r = run(V[v].sig, mins * 60, V[v].drift, V[v].sig2, V[v].at, V[v].noisy);
      if (r.old_max > old_max) old_max = r.old_max;
      old_off += r.old_off / keys;
      if (r.old_gate > old_gate) old_gate = r.old_gate;
      i1_over += r.item1_over;
      newg += r.new_gate16 / 16.0 / keys;
      if (r.new_gate16 / 16.0 > newg_max) newg_max = r.new_gate16 / 16.0;
      new_off += r.new_off / keys;
      new_over += r.new_over;
      if (r.new_max > new_max) new_max = r.new_max;
      ready += r.ready_s / keys;
    }
    // Lowest safe static point = a threshold no key crossed at rest: the
    // setting (counts past the key's rest) and the real depth it fires at
    // (counts past the true mean)
    const double t_old = old_max + 1, real_old = t_old - old_off;
    const double t_i1 = old_gate + 1, real_i1 = t_i1 - old_off;
    const double t_new = floor(newg_max) + 1, real_new = t_new - new_off;
    printf("\n%s\n", V[v].name);
    if (V[v].sig2 == 0) {
      printf("  2.09    rest %.1f under the true mean, deepest idle reading %.0f over it -> lowest safe point %.0f counts "
             "(%.2f mm set), fires %.1f counts = %.3f mm real\n", old_off, old_max, t_old, t_old / CPM, real_old, real_old / CPM);
      printf("  item 1  noise floor up to %d -> lowest point %.0f counts (%.2f mm set), fires %.1f = %.3f mm real\n",
             old_gate, t_i1, t_i1 / CPM, real_i1, real_i1 / CPM);
    }
    printf("  2.10    ready after %.1f s, rest %.2f off the mean, gate %.2f avg / %.2f max counts, deepest idle "
           "reading %.2f over the mean, %d frames over the gate -> lowest point %.0f counts (%.2f mm), fires %.1f = %.3f mm real\n",
           ready, new_off, newg, newg_max, new_max, new_over, t_new, t_new / CPM, real_new, real_new / CPM);
    fflush(stdout);
  }
  return 0;
}
