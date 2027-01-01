/*
 * Rapid Trigger + (4.0 and 4.1, core/soul_rtp.h) in the real key pipeline on
 * the PC: the same taps on the same key with and without its flag.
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
 *
 * 4.1, a floor that gives too little for a share of the squash (Q = 2 counts,
 * Q = 0): the pressure part goes by the smallest change the key's noise
 * allows, and what it can see there is the stem as it starts to come up. So
 * these taps lift as a finger does: the stem comes up from rest, slowly at
 * first (the whole travel in 30 ms, the way going with the square of the
 * time). Parts, for each Q in a pair of runs of its own: 40 taps in which the
 * pressure part must come on (Q 2), taps with it on, the same with "off the
 * floor only" (what 4.0 did on such a floor), the key held still for 20 s,
 * the reading shifted by 4 counts with no change of the push, what the key
 * learnt forgotten and learnt again, knocks on the desk during a hold.
 * In no scan of a run may the key be down while the usual rules, which run
 * on underneath, have it up; no let-go may be taken back in the taps.
 * STIFF=0: without these parts; STIFF=1: only these. KNOCK_BY=, KNOCK_MS=:
 * another small knock.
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
#define PTS 60000 // (a finger's lift is 120 points)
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
// D against the usual rules' own answer, which Rapid Trigger + leaves running
// underneath (Intent Trigger's state, or the direction Rapid Trigger keeps):
// scans in which D was reported down while they had it up (never: it only
// adds earlier let-gos), and when they last let go
static bool usual_intent;
static int later_scans;
static bool usual_was;
static double usual_up_at;
// The slot of D as it is at every scan (4.1): a call being checked, and
// whether it was made the stiff way
static int call_scans, call_stiff, call_out;
static bool usual_of(int k) {
  return usual_intent ? intent_state[k].pressed : key_matrix[k].key_dir == KEY_DIR_DOWN;
}
static void run_to(double end) {
  while (t_now < end) {
    step_scan();
    for (int f = 0; f < 2; f++)
      if (changes[keys[f]] != seen[f]) {
        seen[f] = changes[keys[f]];
        if (ev_n[f] < EVS)
          evs[f][ev_n[f]++] = (ev_t){changed_at[keys[f]], was[keys[f]]};
      }
    const bool usual = usual_of(keys[0]);
    later_scans += key_matrix[keys[0]].is_pressed && !usual;
    if (usual_was && !usual)
      usual_up_at = t_now;
    usual_was = usual;
    const rtp_slot_t *sl = rtp_slot((uint32_t)keys[0]);
    if (sl && sl->state == RTP_FIRED) {
      call_scans++;
      call_stiff += (sl->bits & RTP_B_STIFF) != 0;
      call_out += (sl->bits & RTP_B_OUT) != 0;
    }
  }
}

// The stem comes up from c0 to rest in lift_ms, from rest: slowly at first
// (the way goes with the square of the time), in pieces of a quarter ms
#define LIFT_MS 30.0
static void lift_from(int f, double t, double c0, double lift_ms) {
  const int n = (int)(lift_ms * 4);
  for (int i = 1; i <= n; i++)
    to(f, t + i * 250.0, c0 * (1 - (double)i * i / ((double)n * n)));
}
// A tap of finger f from t on; returns when its rise starts. lift_ms: the
// stem comes up from rest (0: at full speed from the first instant, RISE_MS)
static double tap_lift(int f, double t, double q, double d_ms, double hold_ms, double lift_ms) {
  to(f, t, 0);
  to(f, t += DOWN_MS * 1e3, FLOOR);
  to(f, t += PUSH_MS * 1e3, FLOOR + q);
  to(f, t += hold_ms * 1e3, FLOOR + q);
  to(f, t += d_ms * 1e3, FLOOR);
  if (lift_ms > 0)
    lift_from(f, t, FLOOR, lift_ms);
  else
    to(f, t + RISE_MS * 1e3, 0);
  return t;
}
static double tap_at(int f, double t, double q, double d_ms, double hold_ms) {
  return tap_lift(f, t, q, d_ms, hold_ms, 0);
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

//--------------------------------------------------------------------+
// 4.1: a floor that gives too little, and a finger's lift
//--------------------------------------------------------------------+

enum { S_LEARN, S_ON, S_FLOOR, S_AGAIN, S_PARTS };
#define S_LEARN_N 40
#define SHIFTS 8
#define SHIFT_BY 4.0
#define KNOCKS 4
typedef struct {
  part_t part[S_PARTS];
  int on_after; // taps of the learning part until rule 2 was on (0: it is not)
  int later;    // scans D was reported down while the usual rules had it up
  // ms D's let-go came before the usual rules' own in the same tap (mean, least)
  double own[S_PARTS], own_min[S_PARTS];
  // Let-gos in a part's holds that were taken back, and the longest of them
  int wrong[S_PARTS];
  double wrong_ms[S_PARTS];
  int calls[3]; // S_ON: scans with a call being checked, of them the stiff way, let go
  // The hold: D's changes in it; score, step, wrongs, flags, state before it
  // and at its end
  int hold_changes, hold_row[2][5], sway, noise;
  // The shifts: D's changes in each, when it went up and down again (ms into
  // the shift); score, step, wrongs, flags before each and after the last
  int sh_changes[SHIFTS], sh_row[SHIFTS + 1][4];
  double sh_up[SHIFTS], sh_again[SHIFTS];
  // The knocks: by how many counts, D's changes, for how long it was up, the
  // bump guard's count and wrongs after each
  double kn_by[KNOCKS], kn_up[KNOCKS];
  int kn_changes[KNOCKS], kn_trips[KNOCKS + 1], kn_wrongs[KNOCKS + 1], kn_flags[KNOCKS + 1];
  double scan_us;
  int opts; // 0xBF's options byte
  // After a forget: the row was empty; taps until the pressure part was on
  int forgot_ok, on_again;
} srun_t;

// n taps of both fingers, A 40 ms after D, the stems up from rest. *own: by
// how much D's let-go came before the usual rules' own in the same tap
static void taps_lift(srun_t *r, int part, const char *name, int n, double q) {
  part_t *p = &r->part[part];
  p->name = name, p->n = n;
  r->own[part] = 0, r->own_min[part] = 1e9;
  r->wrong[part] = 0, r->wrong_ms[part] = 0;
  for (int i = 0; i < n; i++) {
    const double t0 = t_now + 1000 + rf(0, 2000), lead[2] = {0, 40e3};
    double rise[2];
    int from[2];
    for (int f = 0; f < 2; f++) {
      rise[f] = tap_lift(f, t0 + lead[f], q, 15, HOLD_MS, LIFT_MS);
      from[f] = ev_n[f];
    }
    run_to(rise[1] + (LIFT_MS + UP_MS) * 1e3);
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
      // A let-go that was taken back: when, for how long (it is in the sums
      // of the part: `wrong`, ms up in all)
      for (int e = from[f] + 1; !f && e + 1 < ev_n[f]; e += 2) {
        const double up = (evs[f][e + 1].t - evs[f][e].t) / 1e3;
        printf("    %s, tap %d: D let go %.1f ms before the rise starts and was down again after %.1f ms\n", name,
               i + 1, (rise[f] - evs[f][e].t) / 1e3, up);
        r->wrong[part]++, r->wrong_ms[part] = fmax(r->wrong_ms[part], up);
      }
    }
    const double d = (usual_up_at - rise[0]) / 1e3 - p->tap[0][i].letgo;
    r->own[part] += d / n, r->own_min[part] = fmin(r->own_min[part], d);
    uint8_t row[RTP_REPORT];
    if (part == S_LEARN && !r->on_after && row_of(keys[0], row) && (row[9] & 1))
      r->on_after = i + 1;
  }
  p->has = row_of(keys[0], p->row);
}
static void row4(int *v) {
  uint8_t row[RTP_REPORT] = {0};
  row_of(keys[0], row);
  v[0] = row[6], v[1] = row[7], v[2] = row[12], v[3] = row[9];
}
// D goes down on the floor from t on (and stays)
static void down_at(double t, double q) {
  to(0, t, 0), to(0, t + DOWN_MS * 1e3, FLOOR), to(0, t + (DOWN_MS + PUSH_MS) * 1e3, FLOOR + q);
}
// ... and is let up, as a finger does
static void up_now(double q) {
  to(0, t_now, FLOOR + q), to(0, t_now + 15e3, FLOOR);
  lift_from(0, t_now + 15e3, FLOOR, LIFT_MS);
  run_to(t_now + (15 + LIFT_MS + UP_MS) * 1e3);
}

static void stiff(const settings_t *s, uint32_t seed, int n, bool with, double q, srun_t *r) {
  memset(r, 0, sizeof(*r));
  ns = 88172645; // (the same noise in both runs)
  memset(oct, 0, sizeof(oct)), memset(oct_at, 0, sizeof(oct_at));
  memset(pt_n, 0, sizeof(pt_n)), memset(pt_at, 0, sizeof(pt_at));
  memset(ev_n, 0, sizeof(ev_n)), memset(seen, 0, sizeof(seen));
  usual_intent = (s->flags & SOUL_KEY_INTENT) != 0;
  trace_on = false;
  start(s, seed);
  led_step = 0, led = 0;
  trace_on = true;
  const double t0 = t_now;
  const uint32_t f0 = frames;
  run_to(t_now + 200e3);
  r->scan_us = (t_now - t0) / (frames - f0);
  srun_t teach;
  taps_lift(&teach, S_ON, "teach", 10, q); // (this floor becomes the keys' bottom)
  flag(keys[0], with);
  later_scans = 0;
  taps_lift(r, S_LEARN, "learning", S_LEARN_N, q);
  call_scans = call_stiff = call_out = 0;
  taps_lift(r, S_ON, "on", n, q);
  r->calls[0] = call_scans, r->calls[1] = call_stiff, r->calls[2] = call_out;
  // "Off the floor only": what 4.0 did on such a floor
  uint8_t out[64], row[RTP_REPORT] = {0};
  CHECK(cmd(SOUL_CMD_RTP, 0, 0, out), "0xBF READ");
  r->opts = out[2];
  CHECK(cmd(SOUL_CMD_RTP, 2, 1, out), "0xBF SET 1");
  run_to(t_now + 300e3);
  taps_lift(r, S_FLOOR, "floor only", n, q);
  CHECK(cmd(SOUL_CMD_RTP, 2, 0, out), "0xBF SET 0");
  run_to(t_now + 300e3);

  // Held still for 20 s: only the noise
  down_at(t_now + 1000, q);
  run_to(t_now + 160e3);
  row4(r->hold_row[0]);
  int before = ev_n[0];
  // (HOLD_S= a longer hold, to count how often a held key is let go)
  run_to(t_now + (getenv("HOLD_S") ? atof(getenv("HOLD_S")) : 20) * 1e6);
  row4(r->hold_row[1]);
  row_of(keys[0], row);
  r->hold_row[1][4] = row[16], r->sway = row[15], r->noise = row[4];
  r->hold_changes = ev_n[0] - before;
  up_now(q);

  // Held; every 300 ms the reading falls by SHIFT_BY counts for 120 ms with
  // no change of the push (a neighbour's magnet, a finger that rolls)
  down_at(t_now + 1000, q);
  run_to(t_now + 200e3);
  for (int i = 0; i < SHIFTS; i++) {
    const double ts = t_now + 1000;
    row4(r->sh_row[i]);
    before = ev_n[0];
    to(0, ts, FLOOR + q), to(0, ts + 200, FLOOR + q - SHIFT_BY);
    to(0, ts + 120e3, FLOOR + q - SHIFT_BY), to(0, ts + 120.2e3, FLOOR + q);
    run_to(ts + 299e3);
    r->sh_changes[i] = ev_n[0] - before;
    r->sh_up[i] = ev_n[0] > before ? (evs[0][before].t - ts) / 1e3 : -1;
    r->sh_again[i] = ev_n[0] > before + 1 ? (evs[0][before + 1].t - ts) / 1e3 : -1;
  }
  row4(r->sh_row[SHIFTS]);
  up_now(q);

  // What the key has learnt is forgotten (0xBF, 1, key: the program's "forget
  // this key") and learnt once more
  CHECK(cmd(SOUL_CMD_RTP, 1, (uint8_t)keys[0], out), "0xBF FORGET");
  row_of(keys[0], row);
  r->forgot_ok = !with || (row[8] == 0 && row[6] == 0 && row[12] == 0 && !(row[9] & 1));
  srun_t again;
  memset(&again, 0, sizeof(again));
  taps_lift(&again, S_LEARN, "again", S_LEARN_N, q);
  r->part[S_AGAIN] = again.part[S_LEARN], r->own[S_AGAIN] = again.own[S_LEARN];
  r->own_min[S_AGAIN] = again.own_min[S_LEARN], r->wrong[S_AGAIN] = again.wrong[S_LEARN];
  r->wrong_ms[S_AGAIN] = again.wrong_ms[S_LEARN], r->on_again = again.on_after;
  // A knock on the desk while D is held: every key's reading moves at once,
  // for 4 ms
  // (KNOCK_BY=counts, KNOCK_MS=: another small knock, to look for trouble)
  const double small = getenv("KNOCK_BY") ? atof(getenv("KNOCK_BY")) : 6;
  const double by[KNOCKS] = {40, -40, small, -small};
  down_at(t_now + 1000, q);
  run_to(t_now + 300e3);
  for (int i = 0; i < KNOCKS; i++) {
    int v[4];
    row4(v);
    r->kn_trips[i] = soul_bump.trips, r->kn_wrongs[i] = v[2], r->kn_flags[i] = v[3];
    before = ev_n[0];
    r->kn_by[i] = knock = by[i], knock_t0 = t_now + 1000;
    knock_us = getenv("KNOCK_MS") ? atof(getenv("KNOCK_MS")) * 1e3 : 4000;
    run_to(t_now + 400e3);
    knock = 0;
    r->kn_changes[i] = ev_n[0] - before;
    for (int e = before; e + 1 < ev_n[0]; e += 2)
      r->kn_up[i] += (evs[0][e + 1].t - evs[0][e].t) / 1e3;
  }
  int v[4];
  row4(v);
  r->kn_trips[KNOCKS] = soul_bump.trips, r->kn_wrongs[KNOCKS] = v[2], r->kn_flags[KNOCKS] = v[3];
  up_now(q);
  r->later = later_scans;
}

// Both runs of one floor, and what must hold of them
static void stiff_pair(const settings_t *s, bool live, uint32_t seed, int n, srun_t *runs) {
  static const double qs[] = {2, 0};
  for (int qi = 0; qi < 2; qi++) {
    const double q = qs[qi];
    for (int with = 0; with < 2; with++) {
      fflush(stdout);
      const pid_t pid = fork();
      if (!pid) {
        live_on = live;
        failures = 0;
        stiff(s, seed, n, with, q, &runs[with]);
        fflush(stdout);
        _exit(failures != 0);
      }
      int st = 0;
      waitpid(pid, &st, 0);
      CHECK(!st, "%s, Q %g: the run %s the flag ended with %d", s->name, q, with ? "with" : "without", st);
    }
    const srun_t *a = &runs[0], *b = &runs[1];
    printf("%s, %s, live readings %s, a floor that gives %g counts, the stem up from rest in %.0f ms:"
           " %.0f us a scan, noise %.1f counts, seed %u\n", getenv("WIRING") ? getenv("WIRING") : "ml2", s->name,
           live ? "on" : "off", q, LIFT_MS, b->scan_us, sd, seed);
    // (the two runs differ by when in a scan a tap falls, as above)
    const double tol = fmax(0.15, 1.5 * b->scan_us / 1e3 / sqrt(n));
    // Never later: in no scan of the whole run was D reported down while the
    // usual rules, which run on underneath, had it up. (Without the flag the
    // two are the same thing: that the test reads them right)
    CHECK(!a->later && !b->later, "Q %g: D down in %d scans in which the usual rules had it up (without the flag %d)",
          q, b->later, a->later);
    CHECK((b->opts & 0x80) == (SOUL_RTP_STIFF ? 0x80 : 0), "Q %g: 0xBF options %#x", q, b->opts);
    double gain[S_PARTS] = {0};
    for (int p = 0; p < S_PARTS; p++) {
      const part_t *x = &a->part[p], *y = &b->part[p];
      const stat_t al = stat(x, 0, false, 0), bl = stat(y, 0, false, 0);
      const stat_t ao = stat(x, 1, false, 0), bo = stat(y, 1, false, 0);
      gain[p] = al.mean - bl.mean;
      printf("  %-10s %2d taps  D up %+.2f (%+.2f..%+.2f) / %+.2f (%+.2f..%+.2f) ms after the rise starts,"
             " without / with: %.2f ms earlier (least %.2f); %.2f before the usual rules' own (least %.2f)\n",
             x->name, x->n, al.mean, al.min, al.max, bl.mean, bl.min, bl.max, gain[p], al.mean - bl.max, b->own[p],
             b->own_min[p]);
      if (y->has)
        printf("             slot: score %d, flags %#x, seats %d, squash %d, noise %.2f, sway %.2f, spread %.1f,"
               " lead %.2f ms, step %d, wrongs %d\n", y->row[6], y->row[9], y->row[8], y->row[3], y->row[4] / 16.0,
               y->row[15] / 64.0, y->row[2] / 2.0, y->row[5] / 4.0, y->row[7], y->row[12]);
      CHECK(!al.odd && !ao.odd && !bo.odd && fabs(bo.mean - ao.mean) <= tol,
            "Q %g, %s: %d odd taps without the flag; A (no flag) up %+.2f / %+.2f ms, %d / %d odd taps", q, x->name,
            al.odd, ao.mean, bo.mean, ao.odd, bo.odd);
      // No tap later than the same tap's usual rules, and the worst tap no
      // later than the worst without the flag
      CHECK(y->has && b->own_min[p] >= 0 && bl.max <= al.max + tol,
            "Q %g, %s: at the least %.2f ms before the usual rules, worst %+.2f ms (without %+.2f)", q, x->name,
            b->own_min[p], bl.max, al.max);
      // Nothing taken back in the taps
      CHECK(!b->wrong[p] && bl.odd == 0, "Q %g, %s: %d let-gos in the holds of %d taps taken back (up for at most"
            " %.1f ms), %d odd taps, wrongs %d", q, x->name, b->wrong[p], x->n, b->wrong_ms[p], bl.odd, y->row[12]);
    }
    printf("             the pressure part: on after %d taps (0: not in the %d learning taps; after a forget %d),"
           " adds %.2f ms to the off-the-floor part's %.2f; calls being checked in %d scans, %d of them made the"
           " stiff way\n", b->on_after, S_LEARN_N, b->on_again, gain[S_ON] - gain[S_FLOOR], gain[S_FLOOR], b->calls[0],
           b->calls[1]);
    CHECK(b->forgot_ok, "Q %g: the row after a forget", q);
    if (q > 0 && SOUL_RTP_STIFF) {
      // The pressure part comes on within the learning taps and then lets go
      // sooner than the off-the-floor part alone, by the stiff way
      const part_t *y = &b->part[S_ON];
      CHECK(b->on_after >= 1 && b->on_after <= S_LEARN_N && (y->row[9] & 1) && y->row[6] >= RTP_SCORE_ON &&
                b->on_again >= 1 && b->on_again <= S_LEARN_N,
            "Q %g: on after %d taps, flags %#x, score %d; after a forget on after %d", q, b->on_after, y->row[9],
            y->row[6], b->on_again);
      CHECK(gain[S_ON] - gain[S_FLOOR] >= fmax(0.5, 2 * tol) && b->calls[1] > 0 && b->calls[2] > 0,
            "Q %g: the pressure part adds %.2f ms (%.2f with it, %.2f off the floor only); %d scans of stiff calls",
            q, gain[S_ON] - gain[S_FLOOR], gain[S_ON], gain[S_FLOOR], b->calls[1]);
    } else {
      CHECK(gain[S_ON] - gain[S_FLOOR] >= -2 * tol, "Q %g: %.2f ms earlier, off the floor only %.2f", q, gain[S_ON],
            gain[S_FLOOR]);
    }
    // Held still for 20 s: it never lets go, nothing is counted
    const int *h0 = b->hold_row[0], *h1 = b->hold_row[1];
    // (what white noise of sd counts alone makes the patient mean wander by:
    // 0.36 of the level's noise, a level being the mean of the readings of a
    // ms, at least one a scan. What drifts slowly comes on top of that)
    const double per = 1e3 / b->scan_us, want = 64 * 0.36 * sd / sqrt(per < 1 ? 1 : per);
    printf("  held 20 s: %d changes (without the flag %d); score %d -> %d, step %d -> %d, wrongs %d -> %d, flags %#x"
           " -> %#x, state %d; sway %d/64, noise %d/16 (read once a scan, %.1f times a ms, the quick noise alone"
           " gives a sway of about %.0f/64; read more often, less; the slow noise adds to it)\n", b->hold_changes,
           a->hold_changes, h0[0], h1[0], h0[1], h1[1], h0[2], h1[2], h0[3], h1[3], h1[4], b->sway, b->noise, per, want);
    CHECK(!a->hold_changes && !b->hold_changes && h0[0] == h1[0] && h0[1] == h1[1] && h0[2] == h1[2] &&
              h1[4] == RTP_HOLD, "Q %g, held 20 s: %d changes, score %d -> %d, step %d -> %d, wrongs %d -> %d, state %d",
          q, b->hold_changes, h0[0], h1[0], h0[1], h1[1], h0[2], h1[2], h1[4]);
    // (learned: not under what the quick noise alone gives, and no more
    // than a count and a half with this rig's slow noise)
    if (SOUL_RTP_STIFF)
      CHECK(b->sway >= 2 && b->sway >= want / 4 && b->sway <= 96,
            "Q %g: sway %d/64, %.0f to 96 expected", q, b->sway, want / 4 < 2 ? 2 : want / 4);
    // The reading shifts and the push does not: a let-go is taken back within
    // the check time and counted, the key is down again by itself
    printf("  shifts of %.0f counts:", SHIFT_BY);
    int went = 0;
    for (int j = 0; j < SHIFTS; j++) {
      const int *v0 = b->sh_row[j], *v1 = b->sh_row[j + 1];
      CHECK(!a->sh_changes[j], "Q %g, shift %d without the flag: %d changes", q, j + 1, a->sh_changes[j]);
      if (!b->sh_changes[j]) {
        CHECK(v1[2] == v0[2], "Q %g, shift %d: no let-go, wrongs %d -> %d", q, j + 1, v0[2], v1[2]);
        continue;
      }
      went++;
      printf(" %d: up at %.1f for %.1f ms, score %d -> %d, step %d -> %d, wrongs %d%s;", j + 1, b->sh_up[j],
             b->sh_again[j] - b->sh_up[j], v0[0], v1[0], v0[1], v1[1], v1[2], v1[3] & 1 ? "" : ", pressure part off");
      CHECK(b->sh_changes[j] == 2 && b->sh_again[j] - b->sh_up[j] <= RTP_CHECK_MAX_MS + 2 && v1[2] == v0[2] + 1 &&
                v1[0] == (v0[0] > RTP_WRONG ? v0[0] - RTP_WRONG : 0) && v1[1] == (v0[1] < RTP_STEPS - 1 ? v0[1] + 1 : RTP_STEPS - 1),
            "Q %g, shift %d: %d changes, up for %.1f ms, wrongs %d -> %d, score %d -> %d, step %d -> %d", q, j + 1,
            b->sh_changes[j], b->sh_again[j] - b->sh_up[j], v0[2], v1[2], v0[0], v1[0], v0[1], v1[1]);
    }
    printf(" %d of %d let go, the pressure part %s after them\n", went, SHIFTS,
           b->sh_row[SHIFTS][3] & 1 ? "still on" : "off");
    CHECK(went < 5 || !(b->sh_row[SHIFTS][3] & 1), "Q %g: %d let-gos taken back and the pressure part is still on", q,
          went);
    // A knock on the desk during a hold: no more changes than without the
    // flag, or what it adds is taken back within the check time
    printf("  knocks on the desk, %g ms:", getenv("KNOCK_MS") ? atof(getenv("KNOCK_MS")) : 4.0);
    for (int j = 0; j < KNOCKS; j++) {
      printf(" %+.0f counts: %d changes (without the flag %d)%s%s, up %.1f ms, wrongs %d -> %d;", b->kn_by[j],
             b->kn_changes[j], a->kn_changes[j], b->kn_trips[j + 1] > b->kn_trips[j] ? ", the guard saw it" : "",
             b->kn_flags[j] & 1 ? "" : " (pressure part off)", b->kn_up[j], b->kn_wrongs[j], b->kn_wrongs[j + 1]);
      CHECK(!(b->kn_changes[j] & 1) && (b->kn_changes[j] <= a->kn_changes[j] ||
                                        b->kn_up[j] <= a->kn_up[j] + RTP_CHECK_MAX_MS + 2),
            "Q %g, knock of %+.0f counts: %d changes, up %.1f ms; without the flag %d, up %.1f ms", q, b->kn_by[j],
            b->kn_changes[j], b->kn_up[j], a->kn_changes[j], a->kn_up[j]);
    }
    printf("\n");
  }
}

#if !defined(SA_RTPLUS_NO_MAIN) // (sa_rtplus_calls_test.c has its own)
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
  srun_t *const sruns = mmap(NULL, 2 * sizeof(srun_t), PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANONYMOUS, -1, 0);
  if (runs == MAP_FAILED || sruns == MAP_FAILED)
    return perror("mmap"), 2;
  // ONLY=number of the settings; ON=0|1: without or with live readings only;
  // STIFF=0|1: without 4.1's parts, or only those
  const char *only = getenv("ONLY"), *only_on = getenv("ON"), *only_stiff = getenv("STIFF");
  for (size_t i = 0; i < 2 * sizeof(sets) / sizeof(sets[0]); i++) {
    const settings_t *s = &sets[i / 2];
    const bool live = !(i & 1);
    if ((only && atoi(only) != (int)(i / 2)) || (only_on && atoi(only_on) != live))
      continue;
    if (!only_stiff || atoi(only_stiff))
      stiff_pair(s, live, seed, n, sruns);
    if (only_stiff && atoi(only_stiff))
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
#endif
