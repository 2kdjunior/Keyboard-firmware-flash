/*
 * Rapid Trigger + (4.0, core/soul_rtp.h) in the real key pipeline on the PC:
 * the same taps on the same key with and without its flag.
 *
 * The pipeline, the scan and the noise are sa_live_test.c's (WIRING= as
 * there: ml2 unless said). The finger is this file's own, set down in counts
 * over the key's rest (SA_TRACE): to the floor (700 counts) in 8 ms, on by Q
 * counts in 2 ms (the finger pushes harder, the stem stands), held, Q
 * drained over D ms while the stem does not move, up in 10 ms, 60 ms up.
 *
 *   sh fw/keyboards/soul-at32/tests/sa_rtplus_run.sh [taps a part, 24] [seed]
 *
 * Both runs get the same fingers and the same noise from the same dice; the
 * readings are the same ones until the first let-go that differs (the scan
 * goes by which keys are held), so what is compared are a part's means and
 * worst cases. D plays with the flag in the second run, A never has it.
 * Parts: first taps (learning), D = 15 ms, D = 8 ms, the same taps with the
 * lights pulling at the sensors, holds in which the push dips and comes
 * back, and taps with the flag taken off again. SHOW=1: every tap.
 */
#define SA_TRACE 1
#define SA_LIVE_NO_MAIN 1
#include "sa_live_test.c"

#include <sys/mman.h>

#include "soul_plus.h"

#define FLOOR 700.0 // (convert(): counts from rest to 4 mm)
enum { DOWN_MS = 8, PUSH_MS = 2, HOLD_MS = 150, RISE_MS = 10, UP_MS = 60 };

// The fingers: counts over the rest, straight lines between points
typedef struct {
  double t, c;
} pt_t;
#define PTS 6000
static pt_t pts[2][PTS];
static int pt_n[2], pt_at[2];
static const int keys[2] = {K_D, K_A};
static void to(int f, double t, double c) {
  if (pt_n[f] == PTS)
    fprintf(stderr, "too many points\n"), exit(1);
  pts[f][pt_n[f]++] = (pt_t){t, c};
}
static double trace_mm(int k, double t) {
  const int f = k == keys[0] ? 0 : k == keys[1] ? 1 : -1;
  if (f < 0 || !pt_n[f] || t <= pts[f][0].t)
    return 0;
  int *at = &pt_at[f];
  while (*at + 1 < pt_n[f] && pts[f][*at + 1].t <= t)
    ++*at;
  while (*at > 0 && pts[f][*at].t > t)
    --*at;
  const pt_t *a = &pts[f][*at];
  const double c = *at + 1 == pt_n[f] ? a->c : a->c + (a[1].c - a->c) * (t - a->t) / (a[1].t - a->t);
  // (convert()'s curve the other way round; past 1 on the floor)
  const double x = c / FLOOR;
  return x <= 0 ? 0 : sensor > 0 ? 4 * log1p(sensor * x) / log1p(sensor) : 4 * expm1(x * log1p(2.1)) / 2.1;
}

// What a key did: every change, when (us)
typedef struct {
  double t;
  bool down;
} ev_t;
#define EVS 4000
static ev_t evs[2][EVS];
static int ev_n[2], seen[2];
static void run_to(double end) {
  while (t_now < end) {
    step_scan();
    for (int f = 0; f < 2; f++)
      if (changes[keys[f]] != seen[f]) {
        seen[f] = changes[keys[f]];
        if (ev_n[f] < EVS)
          evs[f][ev_n[f]++] = (ev_t){changed_at[keys[f]], was[keys[f]]};
      }
  }
}

// A tap of finger f from t on; returns when its rise starts
static double tap_at(int f, double t, double q, double d_ms, double hold_ms) {
  to(f, t, 0);
  to(f, t += DOWN_MS * 1e3, FLOOR);
  to(f, t += PUSH_MS * 1e3, FLOOR + q);
  to(f, t += hold_ms * 1e3, FLOOR + q);
  to(f, t += d_ms * 1e3, FLOOR);
  to(f, t + RISE_MS * 1e3, 0);
  return t;
}

typedef struct {
  double press, letgo; // ms after the finger starts / after the rise starts
  int changes;         // (2: down and up once)
} tap_t;
typedef struct {
  const char *name;
  tap_t tap[2][64];
  int n;
  uint8_t row[RTP_REPORT]; // D's slot after the part (0xBF)
  bool has;
} part_t;

static bool cmd(uint8_t c, uint8_t a, uint8_t b, uint8_t *out) {
  const uint8_t in[64] = {c, a, b};
  bool h;
  memset(out, 0, 64);
  return soul_command(in, out, &h);
}
// The key's row of command 0xBF (false: it has no slot)
static bool row_of(int k, uint8_t *row) {
  uint8_t out[64];
  for (int s = 0; s < SOUL_RTP_SLOTS; s += SOUL_RTP_ROWS) {
    if (!cmd(SOUL_CMD_RTP, 0, (uint8_t)s, out) || out[1] != SOUL_RTP_SLOTS || out[3] != RTP_REPORT)
      return false;
    for (int n = 0; n < SOUL_RTP_ROWS && s + n < SOUL_RTP_SLOTS; n++)
      if (out[4 + n * RTP_REPORT + 14] == k + 1) {
        memcpy(row, &out[4 + n * RTP_REPORT], RTP_REPORT);
        return true;
      }
  }
  return false;
}
static void flag(int k, bool on) {
  for (int p = 0; p < NUM_PROFILES; p++)
    ss()->keys[p][k].flags = (uint8_t)((ss()->keys[p][k].flags & ~SOUL_KEY_RTP) | (on ? SOUL_KEY_RTP : 0));
  run_to(t_now + 400e3); // (the keys are looked up four times a second)
}

// n taps of both fingers, A 40 ms after D
static void taps(part_t *p, const char *name, int n, double q, double d_ms) {
  p->name = name, p->n = n;
  for (int i = 0; i < n; i++) {
    // (anywhere in a scan: the same fingers in both runs, start()'s dice)
    const double t0 = t_now + 1000 + rf(0, 2000), lead[2] = {0, 40e3};
    double rise[2];
    int from[2];
    for (int f = 0; f < 2; f++) {
      rise[f] = tap_at(f, t0 + lead[f], q, d_ms, HOLD_MS);
      from[f] = ev_n[f];
    }
    run_to(rise[1] + (RISE_MS + UP_MS) * 1e3);
    for (int f = 0; f < 2; f++) {
      tap_t *t = &p->tap[f][i];
      *t = (tap_t){-1, 1e9, ev_n[f] - from[f]};
      for (int e = from[f]; e < ev_n[f]; e++)
        if (evs[f][e].down && t->press < 0)
          t->press = (evs[f][e].t - t0 - lead[f]) / 1e3;
        else if (!evs[f][e].down && t->press >= 0 && t->letgo == 1e9)
          t->letgo = (evs[f][e].t - rise[f]) / 1e3;
      if (getenv("SHOW"))
        printf("    %-9s %2d %c  +%.2f %+.2f ms, %d changes\n", name, i, "DA"[f], t->press, t->letgo, t->changes);
    }
  }
  p->has = row_of(keys[0], p->row);
}

typedef struct {
  double mean, min, max;
  int odd; // taps that are not one press and one let-go
} stat_t;
static stat_t stat(const part_t *p, int f, bool press, int from) {
  stat_t s = {0, 1e9, -1e9, 0};
  for (int i = from; i < p->n; i++) {
    const double v = press ? p->tap[f][i].press : p->tap[f][i].letgo;
    s.mean += v / (p->n - from);
    s.min = fmin(s.min, v), s.max = fmax(s.max, v);
    s.odd += p->tap[f][i].changes != 2;
  }
  return s;
}

enum { P_FIRST, P_D15, P_D8, P_LIT, P_OFF, P_PARTS };
#define DIPS 12
typedef struct {
  part_t part[P_PARTS];
  // The dips: D's changes in each, when it went up and down again (ms into
  // the dip), the slot's score, wrongs and flags before and after it
  int dips, dip_changes[DIPS], dip_score[DIPS][2], dip_wrongs[DIPS][2], dip_flags[DIPS][2];
  double dip_up[DIPS], dip_again[DIPS];
  double scan_us;
} run_t;

static void both(const settings_t *s, uint32_t seed, int n, bool with, run_t *r) {
  memset(r, 0, sizeof(*r));
  ns = 88172645; // (the same noise in both runs)
  memset(oct, 0, sizeof(oct)), memset(oct_at, 0, sizeof(oct_at));
  memset(pt_n, 0, sizeof(pt_n)), memset(pt_at, 0, sizeof(pt_at));
  memset(ev_n, 0, sizeof(ev_n)), memset(seen, 0, sizeof(seen));
  trace_on = false; // (start()'s own fingers teach every key its bottom)
  start(s, seed);
  led_step = 0, led = 0;
  trace_on = true;
  const double t0 = t_now;
  const uint32_t f0 = frames;
  run_to(t_now + 200e3);
  r->scan_us = (t_now - t0) / (frames - f0);
  // (the floor with the finger's push on it becomes the keys' bottom)
  part_t teach;
  taps(&teach, "teach", 10, 16, 15);
  flag(keys[0], with);
  taps(&r->part[P_FIRST], "first", 14, 16, 15);
  taps(&r->part[P_D15], "D 15 ms", n, 16, 15);
  taps(&r->part[P_D8], "D 8 ms", n, 16, 8);
  // The lights pull every sensor by the same step now and then
  led_step = getenv("LED") ? atof(getenv("LED")) : led_usual > 0 ? led_usual : 25;
  taps(&r->part[P_LIT], "lights", n, 16, 15);
  led_step = 0, led = 0;
  run_to(t_now + 300e3);
  // Holds in which the push dips (Q gone in 15 ms) and comes straight back,
  // until rule 2 is off again and one more
  for (int i = 0, last = 0; i < DIPS && !last; i++) {
    const double t = t_now + 1000 + rf(0, 2000), dip = t + (DOWN_MS + PUSH_MS + 200) * 1e3;
    uint8_t row[RTP_REPORT] = {0};
    to(0, t, 0), to(0, t + DOWN_MS * 1e3, FLOOR), to(0, t + (DOWN_MS + PUSH_MS) * 1e3, FLOOR + 16);
    to(0, dip, FLOOR + 16), to(0, dip + 15e3, FLOOR), to(0, dip + 30e3, FLOOR + 16);
    run_to(dip - 1000);
    const int before = ev_n[0];
    row_of(keys[0], row);
    r->dip_score[i][0] = row[6], r->dip_wrongs[i][0] = row[12], r->dip_flags[i][0] = row[9];
    last = !(row[9] & 1);
    run_to(dip + 200e3);
    r->dip_changes[i] = ev_n[0] - before;
    r->dip_up[i] = ev_n[0] > before ? (evs[0][before].t - dip) / 1e3 : -1;
    r->dip_again[i] = ev_n[0] > before + 1 ? (evs[0][before + 1].t - dip) / 1e3 : -1;
    row_of(keys[0], row);
    r->dip_score[i][1] = row[6], r->dip_wrongs[i][1] = row[12], r->dip_flags[i][1] = row[9];
    r->dips = i + 1;
    to(0, t_now, FLOOR + 16), to(0, t_now + 15e3, FLOOR), to(0, t_now + 25e3, 0);
    run_to(t_now + 25e3 + UP_MS * 1e3);
  }
  flag(keys[0], false);
  // (as many taps as the other parts: the means of 6 differ too much)
  taps(&r->part[P_OFF], "flag off", n, 16, 15);
}

int main(int argc, char **argv) {
  const int n = argc > 1 ? atoi(argv[1]) : 24;
  const uint32_t seed = argc > 2 ? (uint32_t)atoi(argv[2]) : 1;
  static const settings_t sets[] = {
      {"Rapid Trigger 0.1 mm", 64, 6, 6, false, 0, 6, 8, 0, false},
      {"defaults (Intent Trigger, 0.17 mm)", 116, 11, 11, false, SOUL_KEY_INTENT | SOUL_KEY_PRINT, 6, 8, 0, false},
  };
  if (n < 8 || n > 64)
    return fprintf(stderr, "8 to 64 taps a part\n"), 2;
  if (getenv("SD"))
    sd = atof(getenv("SD"));
  wiring();
  // Each run in a process of its own (as sa_live_test.c: nothing is left of
  // the one before), what it saw comes back in shared memory
  run_t *const runs = mmap(NULL, 2 * sizeof(run_t), PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANONYMOUS, -1, 0);
  if (runs == MAP_FAILED)
    return perror("mmap"), 2;
  // ONLY=number of the settings; ON=0|1: without or with live readings only
  const char *only = getenv("ONLY"), *only_on = getenv("ON");
  for (size_t i = 0; i < 2 * sizeof(sets) / sizeof(sets[0]); i++) {
    const settings_t *s = &sets[i / 2];
    const bool live = !(i & 1);
    if ((only && atoi(only) != (int)(i / 2)) || (only_on && atoi(only_on) != live))
      continue;
    for (int with = 0; with < 2; with++) {
      fflush(stdout);
      const pid_t pid = fork();
      if (!pid) {
        live_on = live;
        failures = 0;
        both(s, seed, n, with, &runs[with]);
        fflush(stdout);
        _exit(failures != 0);
      }
      int st = 0;
      waitpid(pid, &st, 0);
      CHECK(!st, "%s: the run %s the flag ended with %d", s->name, with ? "with" : "without", st);
    }
#define off runs[0]
#define on runs[1]
    printf("%s, %s, live readings %s: %.0f us a scan, noise %.1f counts, seed %u\n",
           getenv("WIRING") ? getenv("WIRING") : "ml2", s->name, live ? "on" : "off", on.scan_us, sd, seed);
    for (int p = 0; p < P_PARTS; p++) {
      const part_t *a = &off.part[p], *b = &on.part[p];
      const stat_t ap = stat(a, 0, true, 0), bp = stat(b, 0, true, 0);
      const stat_t al = stat(a, 0, false, 0), bl = stat(b, 0, false, 0);
      const stat_t ao = stat(a, 1, false, 0), bo = stat(b, 1, false, 0);
      const stat_t aop = stat(a, 1, true, 0), bop = stat(b, 1, true, 0);
      printf("  %-8s %2d taps  D: down +%.2f / +%.2f ms, up %+.2f (%+.2f..%+.2f) / %+.2f (%+.2f..%+.2f) ms"
             " after the rise starts, without / with\n", a->name, a->n, ap.mean, bp.mean, al.mean, al.min, al.max,
             bl.mean, bl.min, bl.max);
      if (b->has)
        printf("           slot: score %d, flags %d, seats %d, squash %d, noise %.2f, spread %.1f, lead %.2f ms,"
               " step %d, wrongs %d\n", b->row[6], b->row[9], b->row[8], b->row[3], b->row[4] / 16.0,
               b->row[2] / 2.0, b->row[5] / 4.0, b->row[7], b->row[12]);
      // What two runs of the same taps may differ by, ms: when in a scan a
      // tap falls is not the same once a let-go has differed
      const double tol = fmax(0.15, 1.5 * on.scan_us / 1e3 / sqrt(a->n));
      // The presses are the usual rules' own; A, without the flag, as ever.
      // (Presses within 0.3 ms: with early presses a key waits half as long
      // after 48 strokes and a quarter after 96 (matrix_trust), the two runs
      // get there a stroke apart, and the part in which that falls then
      // differs by up to a quarter of a millisecond, on A as well, which
      // never has the flag. That presses fall in the very same scan with
      // and without the flag is the emulator tests' to say)
      const double tolp = fmax(tol, 0.3);
      CHECK(fabs(bp.mean - ap.mean) <= tolp && !bp.odd == !ap.odd,
            "%s: D pressed +%.2f ms with the flag, +%.2f without", a->name, bp.mean, ap.mean);
      CHECK(!ao.odd && !bo.odd && fabs(bo.mean - ao.mean) <= tol && fabs(bop.mean - aop.mean) <= tolp,
            "%s: A (no flag) up %+.2f / %+.2f ms, down +%.2f / +%.2f, %d / %d odd taps", a->name, ao.mean, bo.mean,
            aop.mean, bop.mean, ao.odd, bo.odd);
      CHECK(!al.odd, "%s: %d odd taps without the flag", a->name, al.odd);
      if (p == P_LIT) {
        // (said, and held to: at most one tap in eight taken back)
        printf("           lights: %d of %d taps with a let-go taken back, wrongs %d\n", bl.odd, b->n, b->row[12]);
        CHECK(bl.odd * 8 <= b->n, "lights: %d of %d taps with a let-go taken back", bl.odd, b->n);
        continue;
      }
      // Never later than the usual rules, nothing taken back
      CHECK(!bl.odd && bl.max <= al.max + tol && bl.mean <= al.mean + (p == P_OFF ? tol : 0.05),
            "%s: with the flag up %+.2f (worst %+.2f) ms, without %+.2f (worst %+.2f); %d odd taps", a->name,
            bl.mean, bl.max, al.mean, al.max, bl.odd);
      if (p == P_FIRST) {
        CHECK(b->has && !b->row[12] && !a->has, "first taps: slot %d, wrongs %d; without the flag slot %d",
              b->has, b->row[12], a->has);
        // Until rule 1 has its seats the two runs are the same: to the
        // reading where a key is read once a scan. Where keys are always
        // read, a flagged key held on the floor is read as often as a moving
        // one (SOUL_RTP_WANTS), so its readings fall elsewhere: within 0.3 ms
        const double lim = live ? 0.3 : 0;
        int same = 0;
        while (same < a->n && fabs(a->tap[0][same].press - b->tap[0][same].press) <= lim &&
               fabs(a->tap[0][same].letgo - b->tap[0][same].letgo) <= lim)
          same++;
        printf("           the first %d taps at the same instants as without the flag (within %.1f ms)\n", same, lim);
        CHECK(same >= RTP_SEATS_MIN - 1, "only the first %d taps are the same", same);
      }
      if (p == P_D15 || p == P_D8) {
        const double d = p == P_D15 ? 15 : 8, gain = al.mean - bl.mean;
        int drain = 0;
        for (int j = 0; j < b->n; j++)
          drain += b->tap[0][j].letgo < 0;
        printf("           %.2f ms earlier (%.2f..%.2f against the usual mean), %d of %d while the push drains\n",
               gain, al.mean - bl.max, al.mean - bl.min, drain, b->n);
        CHECK(b->has && b->row[6] >= RTP_SCORE_ON && (b->row[9] & 1), "%s: score %d, flags %d", a->name,
              b->row[6], b->row[9]);
        // (a push that drains in 8 ms is at the rule's own limit of 2 counts
        // a ms: some of those it leaves to rule 1)
        CHECK(gain >= d / 4 && drain * 4 >= b->n * (p == P_D15 ? 3 : 2), "%s: %.2f ms earlier, %d of %d in the drain",
              a->name, gain, drain, b->n);
      }
      if (p == P_OFF)
        CHECK(!b->has && fabs(bl.mean - al.mean) <= tol, "flag off again: slot %d, up %+.2f / %+.2f ms", b->has,
              al.mean, bl.mean);
    }
    // The key lets go and comes back by itself, each time counted as wrong
    // (4 off the score); then rule 2 is off again and the dip goes by
    printf("  dips     ");
    for (int j = 0; j < on.dips; j++) {
      const bool live = on.dip_flags[j][0] & 1;
      printf(" %d: up at %.1f, down again at %.1f ms, score %d -> %d, wrongs %d%s;", j + 1, on.dip_up[j],
             on.dip_again[j], on.dip_score[j][0], on.dip_score[j][1], on.dip_wrongs[j][1],
             on.dip_flags[j][1] & 1 ? "" : ", rule 2 off");
      CHECK(!off.dip_changes[j], "dip %d without the flag: %d changes", j + 1, off.dip_changes[j]);
      if (live)
        CHECK(on.dip_changes[j] == 2 && on.dip_wrongs[j][1] == on.dip_wrongs[j][0] + 1 &&
                  on.dip_score[j][1] == on.dip_score[j][0] - RTP_WRONG,
              "dip %d: %d changes, wrongs %d -> %d, score %d -> %d", j + 1, on.dip_changes[j], on.dip_wrongs[j][0],
              on.dip_wrongs[j][1], on.dip_score[j][0], on.dip_score[j][1]);
      else
        CHECK(!on.dip_changes[j] && j, "dip %d, rule 2 off: %d changes", j + 1, on.dip_changes[j]);
    }
    printf("\n");
    CHECK(on.dips < DIPS && !(on.dip_flags[on.dips - 1][0] & 1), "rule 2 still on after %d dips", on.dips);
  }
  printf("%d checks, %d failures\n", checks, failures);
  return failures != 0;
}
