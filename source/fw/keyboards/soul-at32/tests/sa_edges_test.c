/*
 * Every edge while every sensor moves at once (round 9, S2 of the audit of
 * 3.1.1): sa_shift_test.c looks at where the keys are once the keyboard has
 * found the shift, this one counts each press and let-go from the first scan
 * of it on. One the hands did not make is a fault, and so is one they made
 * that does not come, or comes twice.
 *
 * The key pipeline and the model of the scan are sa_live_test.c's.
 *
 *   sa_edges_test quick|full [seed]
 *   KIND=n one kind of settings, PART=letters (o hands off, w held keys,
 *   m moving keys, l lights, c the same strokes with no shift, p half the
 *   keys at once), SHOW=1 every case with a fault, LIVE=0
 *   "always reading" off, SD=noise
 *
 * Quick: no edge at all with the hands off, nor when nothing shifts. What a
 * finger does in the very moment of it cannot always be told from the shift:
 * at most FEW in a hundred of all cases, and those are shown.
 *
 *   sh fw/keyboards/soul-at32/tests/sa_edges_run.sh [quick|full]
 */
#define SA_LIVE_NO_MAIN 1
#include "sa_live_test.c"

#define FEW 4
static int tries, bad, edges_all;
static const char *show;
static char what[160];

static int all_changes(void) {
  int n = 0;
  for (int k = 0; k < NKEYS; k++)
    n += changes[k];
  return n;
}
// The light (or the supply) goes to `to` within `ms`
static double shift_to, shift_from, shift_t0, shift_us;
static void run_shift(double ms) {
  for (const double end = t_now + ms * 1000; t_now < end;) {
    const double x = shift_us > 0 ? (t_now - shift_t0) / shift_us : 1;
    led = shift_from + (shift_to - shift_from) * (x < 0 ? 0 : x > 1 ? 1 : x);
    step_scan();
  }
}
static void shift(double to, double ms) {
  shift_from = led, shift_to = to, shift_t0 = t_now, shift_us = ms * 1000;
}
// Runs in a process of its own (the pipeline cannot start afresh); what it
// found comes back in the exit code
typedef struct {
  double by, ms, uneven;
  int n;       // keys that move or are held
  double when; // ms after the start of the shift that they do
} try_t;
static int job(int (*f)(const try_t *), const try_t *c) {
  int st = 0;
  rn(2); // (each case somewhere else in the scan)
  fflush(stdout);
  const pid_t pid = fork();
  if (!pid) {
    int e = f(c);
    _exit(e > 250 ? 250 : e);
  }
  waitpid(pid, &st, 0);
  const int e = WIFEXITED(st) ? WEXITSTATUS(st) : 255;
  tries++;
  bad += e != 0;
  edges_all += e;
  if (e && show)
    printf("    %s: %+.0f in %.0f ms, uneven %.2f, %d keys, at %.1f ms: %d\n",
           what, c->by, c->ms, c->uneven, c->n, c->when, e);
  return e;
}

static void ready(const try_t *c) {
  led_uneven = c->uneven;
  run_ms(c->ms + rf(0, 2)); // (somewhere in a scan)
  memset(changes, 0, sizeof(changes));
}

// Nobody touches a key: no edge at all, there and back
static int hands_off(const try_t *c) {
  ready(c);
  shift(c->by, c->ms);
  run_shift(c->ms + 1500);
  shift(0, c->ms);
  run_shift(c->ms + 1500);
  return all_changes();
}

// Up to ten keys that fingers hold, or a palm on those next to each other
static int at(const try_t *c, int j) {
  static const int finger[10] = {31, 46, 17, 33, 20, 50, 8, 62, 5, 40};
  return c->n > 10 ? 15 + j : finger[j];
}

// Keys held down all through it, then let go: one edge each
static int held(const try_t *c) {
  for (int j = 0; j < c->n; j++)
    go(at(c, j), 3.6 - 0.2 * (j % 4), 150);
  run_ms(300);
  ready(c);
  shift(c->by, c->ms);
  run_shift(c->ms + 1000);
  int e = all_changes();
  for (int j = 0; j < c->n; j++)
    e += !was[at(c, j)];
  memset(changes, 0, sizeof(changes));
  for (int j = 0; j < c->n; j++)
    go(at(c, j), 0, 150);
  run_ms(300);
  for (int j = 0; j < c->n; j++)
    e += abs(changes[at(c, j)] - 1) + was[at(c, j)];
  return e + all_changes() - c->n;
}

static int count_strokes(const try_t *c, int each) {
  int e = 0;
  for (int k = 0; k < NKEYS; k++) {
    int want = 0;
    for (int j = 0; j < c->n; j++)
      want |= at(c, j) == k;
    e += abs(changes[k] - want * each);
  }
  return e;
}

// Keys that go down around the time of it, and up again
static int pressed_in_it(const try_t *c) {
  ready(c);
  if (c->when >= 0)
    shift(c->by, c->ms);
  for (int j = 0; j < c->n; j++)
    go(at(c, j), 3.6, 150);
  for (int j = 0; j < c->n; j++)
    hand[at(c, j)].t0 += (c->when > 0 ? c->when : 0) * 1000 + rf(0, 3000);
  if (c->when < 0)
    run_ms(-c->when), shift(c->by, c->ms);
  run_shift(120 + (c->when > 0 ? c->when : 0));
  int e = count_strokes(c, 1);
  for (int j = 0; j < c->n; j++)
    go(at(c, j), 0, 150), hand[at(c, j)].t0 += rf(0, 3000);
  run_shift(1000);
  return e + count_strokes(c, 2) * !e;
}

// Keys that are down and go up around the time of it
static int let_go_in_it(const try_t *c) {
  for (int j = 0; j < c->n; j++)
    go(at(c, j), 3.6, 150);
  run_ms(200);
  ready(c);
  if (c->when >= 0)
    shift(c->by, c->ms);
  for (int j = 0; j < c->n; j++)
    go(at(c, j), 0, 150), hand[at(c, j)].t0 += (c->when > 0 ? c->when : 0) * 1000;
  if (c->when < 0)
    run_ms(-c->when), shift(c->by, c->ms);
  run_shift(120 + (c->when > 0 ? c->when : 0));
  int e = count_strokes(c, 1);
  run_shift(1000);
  return e + (count_strokes(c, 1) && !e);
}

// A drum roll of four fingers, 12 ms apart, through it
static int roll(const try_t *c) {
  ready(c);
  static int want[NKEYS];
  for (int s = 0; s < 40; s++) {
    if (s == 12)
      shift(c->by, c->ms);
    const int k = at(c, s % 4), up = at(c, (s + 2) % 4);
    go(k, 3.2, 250), want[k]++;
    if (s > 1)
      go(up, 0, 250), want[up]++;
    run_shift(26);
  }
  for (int j = 0; j < 4; j++)
    if (hand[at(c, j)].to > 0)
      go(at(c, j), 0, 250), want[at(c, j)]++;
  run_shift(300);
  int e = 0;
  for (int k = 0; k < NKEYS; k++)
    e += abs(changes[k] - want[k]);
  return e;
}

// Lights: up and down, slow, fast and in steps
static int lights(const try_t *c) {
  ready(c);
  for (int s = 0; s < 40; s++) {
    shift(c->by * rf(0, 1), rn(3) ? c->ms : 0);
    run_shift(c->ms + rf(5, 60));
  }
  return all_changes();
}

// ... and keys that go down and up in the middle of them
static int typing(const try_t *c) {
  ready(c);
  int e = 0;
  for (int s = 0; s < 12; s++) {
    memset(changes, 0, sizeof(changes));
    const int k = at(c, s % c->n);
    go(k, 3.2, 80 + 30 * (s % 6));
    for (int up = 0; up < 2; up++) {
      for (int j = 0; j < 8; j++) {
        shift(c->by * rf(0, 1), rn(3) ? c->ms : 0);
        run_shift(rf(5, 25));
      }
      if (!up)
        go(k, 0, 80 + 30 * (s % 6));
    }
    e += abs(changes[k] - 2) + all_changes() - changes[k];
  }
  return e;
}

static void totals(const char *name) {
  printf("  %-24s %5d cases, %4d with a fault, %5d faults\n", name, tries, bad,
         edges_all);
  fflush(stdout);
}

int main(int argc, char **argv) {
  const bool full = argc > 1 && !strcmp(argv[1], "full");
  const uint32_t seed = argc > 2 ? (uint32_t)atoi(argv[2]) : 1;
  const char *kind = getenv("KIND"), *part = getenv("PART");
  show = full ? getenv("SHOW") : "1";
  if (getenv("SD"))
    sd = atof(getenv("SD"));
  live_on = !getenv("LIVE") || atoi(getenv("LIVE"));
  wiring();
  static const double by[] = {170, -170, 60, 250, 100, 30, -60, -100, -250, -30};
  static const double ms[] = {0, 10, 1, 3, 30, 100};
  static const double whens[] = {0, 2, -12, -5, 5, 12, 25};
  static const int many[] = {1, 6, 2, 3, 4, 8};
  const size_t nby = full ? 10 : 4, nms = full ? 6 : 2, nwhen = full ? 7 : 3,
               nmany = full ? 6 : 2;
  int all = 0, all_bad = 0, none_bad = 0;
  for (size_t i = 0; i < sizeof(kinds) / sizeof(kinds[0]); i++)
    for (int cold = 0; cold < 2; cold++) {
      // (Quick: the plain settings and the keenest)
      if (kind ? atoi(kind) != (int)i : !full && i != 0 && i != 4)
        continue;
      int out[2];
      fflush(stdout);
      if (pipe(out))
        return 2;
      const pid_t pid = fork();
      if (pid) {
        int st, r[3] = {0, 1, 1};
        close(out[1]);
        if (read(out[0], r, sizeof(r)) != sizeof(r))
          r[1] = r[2] = 1;
        close(out[0]);
        waitpid(pid, &st, 0);
        all += r[0], all_bad += r[1], none_bad += r[2];
        continue;
      }
      if (cold) {
        rs = seed * 2654435761u | 1;
        gauss_init();
        playing = false;
        t_now = now_us;
        boot(&kinds[i], 1);
        wl_cache[SOUL_SETTINGS_OFFSET + offsetof(soul_settings_t, live_off)] = !live_on;
        t_now = now_us;
        playing = true;
        memset(changes, 0, sizeof(changes));
      } else
        start(&kinds[i], seed);
      led_step = led = 0;
      int sum = 0, sum_bad = 0, sum_none = 0;
#define PARTS(letter, name, ...)                                               \
  if (!part || strchr(part, letter)) {                                         \
    tries = bad = edges_all = 0;                                               \
    snprintf(what, sizeof(what), "%s", name);                                  \
    __VA_ARGS__;                                                               \
    totals(name);                                                              \
    sum += tries, sum_bad += bad;                                              \
    sum_none += letter == 'o' || letter == 'c' ? bad : 0;                      \
  }
      printf("%s, %s\n", kinds[i].name,
             cold ? "straight after the calibration" : "warmed up");
      PARTS('o', "hands off",
            for (size_t a = 0; a < nby; a++) for (size_t b = 0; b < nms; b++)
                for (int u = 0; u < 2; u++)
                    job(hands_off, &(try_t){by[a], ms[b], u * 0.25, 0, 0}));
      PARTS('w', "keys held through it",
            for (size_t a = 0; a < nby; a++) for (size_t b = 0; b < nms; b += 2)
                for (int u = 0; u < 2; u++) for (size_t n = 0; n < nmany; n++)
                    job(held, &(try_t){by[a], ms[b], u * 0.25, many[n], 0}));
      PARTS('m', "pressed during it",
            for (size_t a = 0; a < nby; a++) for (size_t w = 0; w < nwhen; w++)
                for (int u = 0; u < 2; u++) for (size_t n = 0; n < nmany; n++)
                    job(pressed_in_it, &(try_t){by[a], (w & 1) * 10, u * 0.25, many[n], whens[w]}));
      PARTS('m', "let go during it",
            for (size_t a = 0; a < nby; a++) for (size_t w = 0; w < nwhen; w++)
                for (int u = 0; u < 2; u++) for (size_t n = 0; n < nmany; n++)
                    job(let_go_in_it, &(try_t){by[a], (w & 1) * 10, u * 0.25, many[n], whens[w]}));
      PARTS('m', "a roll through it",
            for (size_t a = 0; a < nby; a++) for (int u = 0; u < 2; u++)
                job(roll, &(try_t){by[a], 0, u * 0.25, 4, 0}));
      PARTS('l', "lights that change",
            for (size_t b = 0; b < nms; b++) for (int u = 0; u < 2; u++)
                job(lights, &(try_t){60, ms[b], u * 0.25, 0, 0}));
      PARTS('l', "typing while they change",
            for (size_t b = 0; b < nms; b++) for (int u = 0; u < 2; u++)
                job(typing, &(try_t){60, ms[b], u * 0.25, 5, 0}));
      // (Every finger at once, a palm: what looks most like a shift is none)
      PARTS('c', "no shift at all",
            for (int n = 0; n < 5; n++) for (int up = 0; up < 2; up++) {
              static const int keys[] = {1, 6, 10, 20, 30};
              job(up ? let_go_in_it : pressed_in_it, &(try_t){0, 0, 0, keys[n], 0});
            });
      // (Half of them in one moment: once in some hundred a key too many)
      PARTS('p', "half the keys at once",
            for (int up = 0; up < 2; up++)
              job(up ? let_go_in_it : pressed_in_it, &(try_t){0, 0, 0, 34, 0}));
      PARTS('w', "a palm through it",
            for (size_t a = 0; a < nby; a++)
                job(held, &(try_t){by[a], 0, 0.25, 20, 0}));
      const int r[3] = {sum, sum_bad, sum_none};
      if (write(out[1], r, sizeof(r)) != sizeof(r))
        _exit(1);
      fflush(stdout);
      _exit(0);
    }
  printf("edges during a shift of every sensor: %d cases, %d with a fault\n",
         all, all_bad);
  printf("  of them with no finger moving, or no shift: %d (quick: 0 allowed); "
         "all: at most %d in a hundred allowed\n",
         none_bad, FEW);
  return (none_bad && !full) || all_bad * 100 > all * FEW || !all;
}
