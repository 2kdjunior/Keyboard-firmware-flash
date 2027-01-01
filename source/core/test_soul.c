/* Host tests for soul_core.c: make -C core test-soul (also run by make test) */
#include "soul_core.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int checks, failed;
#define CHECK(cond, ...)                                                       \
  do {                                                                         \
    checks++;                                                                  \
    if (!(cond)) {                                                             \
      failed++;                                                                \
      printf("FAIL %s:%d: ", __FILE__, __LINE__);                              \
      printf(__VA_ARGS__);                                                     \
      printf("\n");                                                            \
    }                                                                          \
  } while (0)

#define DT 500u /* 2 kHz scan */

// Move a key linearly from `from` to `to` over `ms`, feeding Intent Trigger.
// Returns the travel at which the key first changed state (or -1).
typedef struct {
  intent_state_t st;
  soul_key_t k;
  uint8_t ap;
  uint8_t rt_down, rt_up; // 0 = Intent Trigger only
  bool cont;              // Rapid Trigger Continuous
  uint32_t t;
  uint8_t d;
  int fired_at, released_at;
} sim_t;

static void sim_init(sim_t *s, uint8_t ap) {
  memset(s, 0, sizeof(*s));
  soul_key_t k = SOUL_KEY_DEFAULT;
  s->k = k;
  s->k.flags |= SOUL_KEY_INTENT;
  s->ap = ap;
  s->cont = true;
  s->t = 1000;
  s->fired_at = s->released_at = -1;
}

static void sim_move(sim_t *s, int to, double ms) {
  int from = s->d;
  int steps = (int)(ms * 1000 / DT);
  if (steps < 1)
    steps = 1;
  for (int i = 1; i <= steps; i++) {
    int d = from + (to - from) * i / steps;
    bool before = s->st.pressed;
    s->t += DT;
    s->d = (uint8_t)d;
    bool now = intent_step_rt(&s->st, &s->k, s->ap, s->rt_down, s->rt_up,
                              s->cont, s->d, s->d, s->t, false);
    if (!before && now && s->fired_at < 0)
      s->fired_at = d;
    if (before && !now && s->released_at < 0)
      s->released_at = d;
  }
}


static void test_dead_zone(void) {
  soul_key_t k = SOUL_KEY_DEFAULT;
  k.top_dz = 10;
  k.bottom_dz = 20;
  CHECK(soul_dead_zone(&k, 0) == 0, "0");
  CHECK(soul_dead_zone(&k, 10) == 0, "top zone edge");
  CHECK(soul_dead_zone(&k, 11) == 11, "past top zone");
  CHECK(soul_dead_zone(&k, 234) == 234, "before bottom zone");
  CHECK(soul_dead_zone(&k, 235) == 255, "in bottom zone");
  k.bottom_dz = 0;
  CHECK(soul_dead_zone(&k, 254) == 254, "no bottom zone");
}

static void test_speed_fast_loop(void) {
  // Main loop at 20 kHz, ADC refresh at about 1.8 kHz (stair steps): the speed
  // must stay near the true 4 units/ms (64 x16), never several times it
  soul_speed_t sp = {0};
  int32_t lo = 1 << 30, hi = -(1 << 30);
  for (uint32_t t = 0; t < 40000; t += 50) {
    uint32_t adc_t = t / 550 * 550;          // time of the last ADC refresh
    uint8_t d = (uint8_t)(adc_t * 4 / 1000); // 4 units per ms
    int32_t v = soul_speed_feed(&sp, d, 1000 + t);
    if (t > 3000) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  CHECK(lo >= 32 && hi <= 110, "fast loop speed %d..%d (true 64)", (int)lo,
        (int)hi);
}

static void test_speed(void) {
  soul_speed_t sp = {0};
  int32_t v = 0;
  // 2 units per sample at 500 us = 4 units/ms = 64 x16
  for (int i = 0; i < 10; i++)
    v = soul_speed_feed(&sp, (uint8_t)(i * 2), 1000 + (uint32_t)i * DT);
  CHECK(v == 64, "steady speed %d", (int)v);
  // Flicker of one unit at rest stays tiny
  soul_speed_t sp2 = {0};
  for (int i = 0; i < 20; i++)
    v = soul_speed_feed(&sp2, (uint8_t)(10 + (i & 1)), 1000 + (uint32_t)i * DT);
  CHECK(v > -16 && v < 16, "flicker speed %d", (int)v);
  // Timer wrap-around
  soul_speed_t sp3 = {0};
  uint32_t t = 0xFFFFFFFFu - 1000u;
  for (int i = 0; i < 8; i++)
    v = soul_speed_feed(&sp3, (uint8_t)(i * 2), t + (uint32_t)i * DT);
  CHECK(v == 64, "wrap speed %d", (int)v);
}

// soul_speed_store writes a full window the way soul_speed_feed does, but it
// does not bump count or stored. Intent Trigger notices a new sample with
// stored; the matrix quiet path only stores once count == SOUL_SPEED_WINDOW.
static void test_speed_store(void) {
  soul_speed_t feed = {0};
  soul_speed_t store = {0};
  for (int i = 0; i < (int)SOUL_SPEED_WINDOW; i++) {
    const uint8_t d = (uint8_t)(10 + i * 2);
    const uint32_t t = 1000 + (uint32_t)i * DT;
    soul_speed_feed(&feed, d, t);
    soul_speed_feed(&store, d, t);
  }
  CHECK(store.count == SOUL_SPEED_WINDOW, "window full, count %u", store.count);
  CHECK(store.stored == (uint8_t)SOUL_SPEED_WINDOW, "window full, stored %u",
        store.stored);
  const uint8_t count_before = store.count;
  const uint8_t stored_before = store.stored;
  for (int i = (int)SOUL_SPEED_WINDOW; i < (int)SOUL_SPEED_WINDOW + 6; i++) {
    const uint8_t d = (uint8_t)(10 + i * 2);
    const uint32_t t = 1000 + (uint32_t)i * DT;
    const int32_t vf = soul_speed_feed(&feed, d, t);
    soul_speed_store(&store, d, t);
    const int32_t va = soul_speed_again(&store);
    CHECK(va == vf, "store+again speed %d, feed %d", (int)va, (int)vf);
    CHECK(store.count == count_before, "store leaves count %u", store.count);
    CHECK(store.stored == stored_before, "store leaves stored %u", store.stored);
    CHECK(feed.count == SOUL_SPEED_WINDOW, "feed keeps count %u", feed.count);
    CHECK(feed.stored == (uint8_t)(stored_before + (i - (int)SOUL_SPEED_WINDOW + 1)),
          "feed bumps stored to %u", feed.stored);
  }
  soul_speed_t empty = {0};
  CHECK(soul_speed_again(&empty) == 0, "again on an empty window is 0");
}

static void test_fast_tap_fires_early(void) {
  sim_t s;
  sim_init(&s, 73); // 1.0 mm actuation
  // A deliberate tap: 2.0 mm in 12 ms (about 12 units/ms)
  sim_move(&s, 146, 12);
  CHECK(s.fired_at >= 0, "fast tap fired");
  CHECK(s.fired_at < 30, "fast tap fired early at %d (actuation 73)", s.fired_at);
}

static void test_slow_sink_waits_for_actuation(void) {
  sim_t s;
  sim_init(&s, 73);
  // A resting finger sinking 0.6 mm over 400 ms (0.1 units/ms)
  sim_move(&s, 44, 400);
  CHECK(s.fired_at < 0, "slow sink above actuation did not fire");
  // Keeps sinking slowly past the actuation point: fires there
  sim_move(&s, 90, 400);
  CHECK(s.fired_at >= 73 && s.fired_at <= 75, "slow press fired at actuation (%d)", s.fired_at);
}

static void test_hold_stays_quick_lift_releases(void) {
  sim_t s;
  sim_init(&s, 73);
  sim_move(&s, 200, 15);
  CHECK(s.st.pressed, "pressed");
  // Steady hold with the finger relaxing upwards slowly by 1 mm over 1 s
  sim_move(&s, 130, 1000);
  CHECK(s.st.pressed, "slow rise while holding keeps the key down");
  // Quick lift of 0.3 mm in 3 ms
  sim_move(&s, 108, 3);
  CHECK(!s.st.pressed, "quick lift released");
  CHECK(s.released_at > 100, "released early, at %d", s.released_at);
  // Push back down quickly: presses again without going back to the top
  s.fired_at = -1;
  sim_move(&s, 140, 4);
  CHECK(s.st.pressed && s.fired_at < 125, "re-press after lift at %d", s.fired_at);
  // All the way up: released and back to idle
  sim_move(&s, 0, 20);
  CHECK(!s.st.pressed && s.st.phase == INTENT_IDLE, "back to idle");
}

static void test_noise_never_fires(void) {
  sim_t s;
  sim_init(&s, 20);
  srand(7);
  for (int i = 0; i < 20000; i++) {
    s.t += DT;
    uint8_t d = (uint8_t)(rand() % 4); // 0-3 units of sensor noise
    intent_step(&s.st, &s.k, s.ap, d, s.t, false);
    CHECK(!s.st.pressed, "noise fired at sample %d", i);
    if (s.st.pressed)
      break;
  }
}

// Drive Key Print with a typing pattern
static bool kp_intent_press; // next kp_stroke presses count as intent fires

static void kp_stroke(key_print_t *kp, uint8_t key, uint32_t *t, int depth,
                      double down_ms, double hold_ms, double up_ms, int ap) {
  int steps = (int)(down_ms * 1000 / DT);
  bool down = false;
  for (int i = 1; i <= steps; i++) {
    *t += DT;
    int d = depth * i / steps;
    kp_feed(kp, key, (uint8_t)d, *t);
    if (!down && d >= ap) {
      down = true;
      kp_logical(kp, key, true, kp_intent_press, *t);
    }
  }
  for (int i = 0; i < (int)(hold_ms * 1000 / DT); i++) {
    *t += DT;
    kp_feed(kp, key, (uint8_t)depth, *t);
  }
  steps = (int)(up_ms * 1000 / DT);
  for (int i = 1; i <= steps; i++) {
    *t += DT;
    int d = depth - depth * i / steps;
    kp_feed(kp, key, (uint8_t)d, *t);
    if (down && d < ap) {
      down = false;
      kp_logical(kp, key, false, false, *t);
    }
  }
  for (int i = 0; i < 40; i++) {
    *t += DT;
    kp_feed(kp, key, (uint8_t)(i & 1), *t);
  }
}

static key_print_t kp;

static void test_key_print_learns(void) {
  kp_init(&kp);
  uint32_t t = 1000;
  kp_start(&kp, t);
  // Key 5: shallow fast presser (about 1.5 mm deep, fast)
  for (int i = 0; i < 20; i++)
    kp_stroke(&kp, 5, &t, 110 + (i % 5), 8, 60, 6, 50);
  // Key 6: deep slow presser (bottoms out, slow)
  for (int i = 0; i < 20; i++)
    kp_stroke(&kp, 6, &t, 250, 40, 120, 40, 50);
  kp_summary_t a, b;
  kp_summary(&kp, 5, &a);
  kp_summary(&kp, 6, &b);
  CHECK(a.strokes == 20 && b.strokes == 20, "strokes %u %u", a.strokes, b.strokes);
  CHECK(a.depth >= 110 && a.depth <= 114, "depth a %u", a.depth);
  CHECK(b.depth >= 248, "depth b %u", b.depth);
  CHECK(a.down_speed > b.down_speed, "fast key faster (%u vs %u)", a.down_speed, b.down_speed);
  CHECK(a.hold_ms_4 < b.hold_ms_4, "hold times %u %u", a.hold_ms_4, b.hold_ms_4);
  CHECK(a.rest_wobble <= 2, "wobble %u", a.rest_wobble);

  kp_suggestion_t sa, sb, sn;
  CHECK(kp_suggest(&kp, 5, &sa), "suggestion for key 5");
  CHECK(kp_suggest(&kp, 6, &sb), "suggestion for key 6");
  CHECK(!kp_suggest(&kp, 7, &sn), "no suggestion without strokes");
  CHECK(sn.actuation == 73, "default actuation without data");
  CHECK(sa.actuation < sb.actuation, "shallow presser gets the higher actuation point (%u vs %u)", sa.actuation, sb.actuation);
  CHECK(sa.actuation > a.rest_wobble + 5, "actuation clear of wobble");
  CHECK(sa.it_speed > sb.it_speed, "fast presser gets a higher Intent Trigger speed (%u vs %u)", sa.it_speed, sb.it_speed);
  CHECK(sa.rt_down >= 4 && sa.rt_down <= 36, "rt in range %u", sa.rt_down);
  CHECK(sb.rt_down > sa.rt_down, "deeper strokes, bigger RT (%u vs %u)", sb.rt_down, sa.rt_down);
  // Dead zones: the top one sits just over the rest wobble and below every
  // firing point; the bottom one only for a key pressed all the way down, and
  // never more than 0.1 mm so Rapid Trigger's let-go is not slowed
  CHECK(sa.top_dz == a.rest_wobble + 1 && sa.top_dz < sa.it_point && sa.top_dz < sa.actuation,
        "top dead zone %u (wobble %u, intent %u)", sa.top_dz, a.rest_wobble, sa.it_point);
  CHECK(!(sa.flags & KP_SUGGEST_ULTRA_OK) || sa.top_dz < SOUL_ULTRA_POINT, "Ultra keys keep 0.10 mm reachable");
  CHECK(sa.bottom_dz == 0, "shallow presser: no bottom dead zone (%u)", sa.bottom_dz);
  CHECK(sb.bottom_dz >= 2 && sb.bottom_dz <= 6, "bottoming key: small bottom dead zone (%u)", sb.bottom_dz);
  CHECK(sn.top_dz == 0 && sn.bottom_dz == 0, "no data: no dead zones");
  soul_key_t dz = SOUL_KEY_DEFAULT;
  dz.top_dz = sa.top_dz;
  CHECK(soul_dead_zone(&dz, a.rest_wobble) == 0 && soul_dead_zone(&dz, sa.it_point) == sa.it_point,
        "with it, the wobble reads 0 and the intent point still reads");
}

static void test_wobble_learned(void) {
  kp_init(&kp);
  uint32_t t = 1000;
  kp_start(&kp, t);
  // A finger resting on the key: drifts slowly between 0 and 9
  for (int r = 0; r < 4; r++)
    for (int i = 0; i < 400; i++) {
      t += DT;
      kp_feed(&kp, 3, (uint8_t)(i < 200 ? i / 22 : (400 - i) / 22), t);
    }
  kp_summary_t s;
  kp_summary(&kp, 3, &s);
  CHECK(s.rest_wobble >= 8 && s.rest_wobble <= 9, "rest wobble %u", s.rest_wobble);
  CHECK(s.strokes == 0, "no strokes from resting (%u)", s.strokes);
}

static void test_pair_retaps(void) {
  kp_init(&kp);
  kp_set_pair(&kp, 0, 0, 1);
  kp_set_pair(&kp, 1, 0, 2);
  kp_start(&kp, UINT32_MAX - 10000u);
  kp_logical(&kp, 0, true, false, UINT32_MAX - 5000u);
  kp_logical(&kp, 0, false, false, 0); // valid release at wrap
  kp_logical(&kp, 1, true, false, 10000);
  kp_logical(&kp, 1, false, false, 20000);
  kp_logical(&kp, 1, true, false, 30000);
  kp_logical(&kp, 2, true, false, 40000);
  CHECK(kp.pairs[0].changes == 1 && kp.pairs[0].sum_gap_ms == 10,
        "same-side retap must not reuse a gap");
  CHECK(kp.pairs[1].changes == 1 && kp.pairs[1].sum_gap_ms == 40,
        "shared key release belongs to both pairs");
  kp_logical(&kp, 0, true, false, 50000);
  kp_logical(&kp, 1, false, false, 60000);
  kp_logical(&kp, 0, false, false, 70000);
  kp_logical(&kp, 0, true, false, 80000);
  CHECK(kp.pairs[0].changes == 2 && kp.pairs[0].overlaps == 1,
        "a retap after an overlap is not a third change");
  kp_logical(&kp, 0, false, false, 90000);
  kp_logical(&kp, 1, true, false, 340000);
  CHECK(kp.pairs[0].changes == 2, "250 ms gap excluded");
  kp_start(&kp, 350000);
  kp_logical(&kp, 1, true, false, 351000);
  CHECK(kp.pairs[0].changes == 0, "key zero is not a pending release");
}

static void test_pairs(void) {
  kp_init(&kp);
  kp_set_pair(&kp, 0, 1, 2); // A=1, D=2
  uint32_t t = 1000;
  kp_start(&kp, t);
  CHECK(kp.pairs[0].a == 1 && kp.pairs[0].b == 2, "pair kept by start");
  // Strafe: A down, D down 30 ms before A up (overlap), then gap of 40 ms
  kp_logical(&kp, 1, true, false, t);
  t += 100000;
  kp_logical(&kp, 2, true, false, t);
  t += 30000;
  kp_logical(&kp, 1, false, false, t);
  t += 100000;
  kp_logical(&kp, 2, false, false, t);
  t += 40000;
  kp_logical(&kp, 1, true, false, t);
  t += 80000;
  kp_logical(&kp, 1, false, false, t);
  // Long pause: not a change
  t += 900000;
  kp_logical(&kp, 2, true, false, t);
  t += 10000;
  // D released first while A not down: nothing
  kp_logical(&kp, 2, false, false, t);
  const kp_pair_t *p = &kp.pairs[0];
  CHECK(p->changes == 2, "changes %u", p->changes);
  CHECK(p->overlaps == 1, "overlaps %u", p->overlaps);
  CHECK(p->sum_overlap_ms == 30, "overlap ms %u", (unsigned)p->sum_overlap_ms);
  CHECK(p->sum_gap_ms == 40, "gap ms %u", (unsigned)p->sum_gap_ms);
  // The last change alone (counter-strafe practice): the D->A gap of 40 ms;
  // the pause and the lone D tap after it left it alone
  CHECK(p->last_ms == 40 && p->last_to == 1, "last change gap 40 ms to A (%d, %u)",
        p->last_ms, p->last_to);
}

static void test_pair_last_change(void) {
  CHECK(sizeof(kp_pair_t) == 20, "kp_pair_t still 20 bytes (%u)", (unsigned)sizeof(kp_pair_t));
  kp_init(&kp);
  CHECK(kp.pairs[0].last_to == 255 && kp.pairs[0].last_ms == 0, "no change yet after init");
  kp_set_pair(&kp, 0, 1, 2); // A=1, D=2
  kp_set_pair(&kp, 1, 3, 4); // W=3, S=4
  CHECK(kp.pairs[0].last_to == 255, "no change yet after set pair");
  uint32_t t = 5000;
  kp_start(&kp, t);
  const kp_pair_t *p = &kp.pairs[0];
  // A -> D with a 12 ms gap
  kp_logical(&kp, 1, true, false, t);
  t += 90000;
  kp_logical(&kp, 1, false, false, t);
  t += 12000;
  kp_logical(&kp, 2, true, false, t);
  CHECK(p->changes == 1 && p->last_ms == 12 && p->last_to == 2, "gap A->D 12 ms (%u, %d, %u)",
        p->changes, p->last_ms, p->last_to);
  // D -> A, both held 25 ms: negative, to A (the key that was pressed in)
  t += 80000;
  kp_logical(&kp, 1, true, false, t);
  CHECK(p->changes == 1 && p->last_to == 2, "overlap not counted before the old key lets go");
  t += 25000;
  kp_logical(&kp, 2, false, false, t);
  CHECK(p->changes == 2 && p->overlaps == 1 && p->last_ms == -25 && p->last_to == 1,
        "overlap D->A 25 ms (%u, %d, %u)", p->changes, p->last_ms, p->last_to);
  // The new key let go first: not a change, last value kept
  t += 60000;
  kp_logical(&kp, 2, true, false, t);
  t += 5000;
  kp_logical(&kp, 2, false, false, t);
  CHECK(p->changes == 2 && p->last_ms == -25 && p->last_to == 1, "aborted change keeps last");
  // 0 ms gap (same reading) counts and is 0
  t += 30000;
  kp_logical(&kp, 1, false, false, t);
  kp_logical(&kp, 2, true, false, t);
  CHECK(p->changes == 3 && p->last_ms == 0 && p->last_to == 2, "0 ms gap (%d)", p->last_ms);
  // Very long overlap: clamped to -32767 ms
  t += 1000;
  kp_logical(&kp, 1, true, false, t);
  t += 40000000u; // 40 s both held
  kp_logical(&kp, 2, false, false, t);
  CHECK(p->last_ms == -32767 && p->last_to == 1, "long overlap clamped (%d)", p->last_ms);
  // The other pair was left alone
  CHECK(kp.pairs[1].changes == 0 && kp.pairs[1].last_to == 255, "W/S untouched");
  // W/S pair works on its own
  t += 100000;
  kp_logical(&kp, 1, false, false, t);
  kp_logical(&kp, 3, true, false, t);
  t += 50000;
  kp_logical(&kp, 3, false, false, t);
  t += 7000;
  kp_logical(&kp, 4, true, false, t);
  CHECK(kp.pairs[1].changes == 1 && kp.pairs[1].last_ms == 7 && kp.pairs[1].last_to == 4,
        "W->S gap 7 ms (%d)", kp.pairs[1].last_ms);
  // Counter wrap: the count rolls over, the last change is still this one
  kp.pairs[1].changes = 0xFFFF;
  t += 50000;
  kp_logical(&kp, 4, false, false, t);
  t += 3000;
  kp_logical(&kp, 3, true, false, t);
  CHECK(kp.pairs[1].changes == 0 && kp.pairs[1].last_ms == 3 && kp.pairs[1].last_to == 3,
        "count wraps, last S->W 3 ms (%u, %d)", kp.pairs[1].changes, kp.pairs[1].last_ms);
  // Start again: cleared
  kp_start(&kp, t);
  CHECK(kp.pairs[0].last_to == 255 && kp.pairs[0].last_ms == 0 && kp.pairs[0].a == 1,
        "start clears the last change");
  // Stopped: nothing recorded
  kp.running = false;
  kp_logical(&kp, 1, true, false, t);
  t += 10000;
  kp_logical(&kp, 1, false, false, t);
  t += 10000;
  kp_logical(&kp, 2, true, false, t);
  CHECK(kp.pairs[0].last_to == 255, "stopped: no last change");
}

static void test_stopped_records_nothing(void) {
  kp_init(&kp);
  uint32_t t = 1000;
  kp_stroke(&kp, 4, &t, 200, 10, 50, 10, 60);
  kp_summary_t s;
  kp_summary(&kp, 4, &s);
  CHECK(s.strokes == 0, "not running: nothing recorded");
}

static void test_ultra_click(void) {
  sim_t s;
  sim_init(&s, 73);
  s.k.flags = SOUL_KEY_ULTRA; // Ultra alone turns Intent Trigger on
  s.k.it_point = 40;          // ignored: Ultra locks the point
  CHECK(SOUL_ULTRA_POINT == 6, "0.10 mm on 4 mm travel = 6 units (%d)", SOUL_ULTRA_POINT);
  CHECK(soul_intent_on(&s.k) && soul_intent_point(&s.k) == SOUL_ULTRA_POINT, "ultra on");
  // The press has to be proven fast on INTENT_RUN readings first, so at
  // 2 kHz a 12 units/ms press fires about 1 ms in: at or under 0.3 mm
  sim_move(&s, 146, 12);
  CHECK(s.fired_at >= SOUL_ULTRA_POINT && s.fired_at <= 20,
        "ultra fired at %d (0.10 mm = %d)", s.fired_at, SOUL_ULTRA_POINT);
  // A very fast slam on Ultra fires within the first millisecond as well
  sim_t f;
  sim_init(&f, 73);
  f.k.flags = SOUL_KEY_ULTRA;
  sim_move(&f, 250, 6);
  CHECK(f.fired_at >= 0 && f.fired_at < 73, "ultra slam fired at %d", f.fired_at);
  sim_t w;
  sim_init(&w, 73);
  w.k.flags = SOUL_KEY_ULTRA;
  sim_move(&w, 50, 500); // resting finger
  CHECK(w.fired_at < 0, "ultra: slow sink does not fire");
  sim_move(&w, 90, 300);
  CHECK(w.fired_at >= 73 && w.fired_at <= 75, "ultra: slow press fires at the firm point (%d)",
        w.fired_at);
}

static void test_single_spike_does_not_fire(void) {
  // One reading jumps 25 units and straight back: needs INTENT_RUN samples
  sim_t s;
  sim_init(&s, 73);
  for (int i = 0; i < 6; i++)
    sim_move(&s, 0, 0.5);
  sim_move(&s, 25, 0.5);
  sim_move(&s, 0, 0.5);
  for (int i = 0; i < 6; i++)
    sim_move(&s, 0, 0.5);
  CHECK(s.fired_at < 0, "single spike fired at %d", s.fired_at);
}

static void test_block_only_firm_point(void) {
  sim_t s;
  sim_init(&s, 73);
  int fired = -1;
  for (int i = 1; i <= 24; i++) {
    s.t += DT;
    uint8_t d = (uint8_t)(146 * i / 24);
    bool was = s.st.pressed;
    intent_step(&s.st, &s.k, s.ap, d, s.t, true);
    if (!was && s.st.pressed && fired < 0)
      fired = d;
  }
  CHECK(fired >= 73 && fired <= 80, "blocked: fast press fired at the firm point (%d)", fired);
  CHECK(!s.st.by_intent, "blocked press is not an intent fire");
}

// Many keys moving fast together (board knocked): the guard trips before any
// of them can fire early; one key alone still fires early
static void test_bump_guard(void) {
  enum { N = 8 };
  intent_state_t st[N];
  soul_key_t k = SOUL_KEY_DEFAULT;
  k.flags |= SOUL_KEY_INTENT;
  soul_bump_t bump = {0};
  memset(st, 0, sizeof(st));
  uint32_t t = 1000;
  int early = 0;
  for (int i = 1; i <= 20; i++) {
    t += DT;
    soul_bump_begin(&bump, t);
    for (int j = 0; j < N; j++) {
      uint8_t d = (uint8_t)(60 * i / 20); // all sink 60 units in 10 ms
      intent_step(&st[j], &k, 73, d, t, bump.active);
      soul_bump_note(&bump, &st[j]);
      if (st[j].pressed)
        early++;
    }
    soul_bump_end(&bump, t);
  }
  CHECK(early == 0, "knock: %d early fires", early);
  CHECK(bump.trips == 1, "knock counted once (%u)", bump.trips);
  // After the guard window a single deliberate press fires early again
  t += SOUL_BUMP_US + 1000;
  intent_state_t one;
  memset(&one, 0, sizeof(one));
  int fired = -1;
  for (int i = 1; i <= 24; i++) {
    t += DT;
    soul_bump_begin(&bump, t);
    uint8_t d = (uint8_t)(146 * i / 24);
    intent_step(&one, &k, 73, d, t, bump.active);
    soul_bump_note(&bump, &one);
    soul_bump_end(&bump, t);
    if (one.pressed && fired < 0)
      fired = d;
  }
  CHECK(fired >= 0 && fired < 30 && one.by_intent, "single key after the guard fired at %d", fired);
  CHECK(bump.trips == 1, "one key does not trip the guard");
}

static key_print_t kp2;

static void test_key_print_intent(void) {
  // Deep, deliberate intent presses on a steady key: Ultra Click is fine
  kp_init(&kp2);
  uint32_t t = 1000;
  kp_start(&kp2, t);
  kp_intent_press = true;
  for (int i = 0; i < 12; i++)
    kp_stroke(&kp2, 3, &t, 200, 12, 60, 10, 8);
  kp_summary_t s;
  kp_summary(&kp2, 3, &s);
  CHECK(s.intent_fires == 12 && s.shallow_fires == 0, "deep intent: %d fires %d shallow",
        s.intent_fires, s.shallow_fires);
  kp_suggestion_t g;
  CHECK(kp_suggest(&kp2, 3, &g), "suggest");
  CHECK(g.flags & KP_SUGGEST_ULTRA_OK, "steady key: Ultra Click ok");
  CHECK(!(g.flags & KP_SUGGEST_INTENT_STRICTER), "not stricter");
  const uint8_t speed_ok = g.it_speed;

  // Same key, then many shallow intent fires (brushing the key): stricter
  for (int i = 0; i < 8; i++)
    kp_stroke(&kp2, 3, &t, 30, 3, 5, 3, 8);
  kp_summary(&kp2, 3, &s);
  CHECK(s.shallow_fires == 8, "shallow fires %d", s.shallow_fires);
  CHECK(kp_suggest(&kp2, 3, &g), "suggest 2");
  CHECK(g.flags & KP_SUGGEST_INTENT_STRICTER, "stricter after shallow fires");
  CHECK(!(g.flags & KP_SUGGEST_ULTRA_OK), "no Ultra Click while it misfires");
  CHECK(g.it_speed > speed_ok * 1 || g.it_speed == 60, "faster press asked (%d vs %d)",
        g.it_speed, speed_ok);
  kp_intent_press = false;
}

// Round 5 ("Fingers or settings?" bench, core/bench/strafe_cost_bench.c):
// Auto optimise took the Intent Trigger speed from half the AVERAGE press, so
// the slower half of counter-strafe presses missed Intent Trigger and waited
// for the firm point, and it lengthened the Rapid Trigger let-go: switches got
// slower than on Soul defaults. kp_suggest now never asks for a faster press
// or a longer let-go than a key has out of the box, unless the key misfired.
static void test_kp_suggest_not_slower(void) {
  static key_print_t kpr;
  kp_init(&kpr);
  uint32_t t = 1000;
  kp_start(&kpr, t);
  // Key 9: a quick counter-strafer, deep presses, half very fast (4 ms down)
  // and half slower (14 ms); quick lifts
  for (int i = 0; i < 24; i++)
    kp_stroke(&kpr, 9, &t, 250, i & 1 ? 14 : 4, 80, 5, 116);
  kp_summary_t s;
  kp_summary(&kpr, 9, &s);
  const int slow_peak = 250 / 14; // linear 14 ms stroke: about 17 units/ms
  CHECK(s.down_speed / 2 > slow_peak, "the old rule (half the average, %u) would miss the slow presses (%d)",
        s.down_speed / 2, slow_peak);
  kp_suggestion_t g;
  const soul_key_t def = SOUL_KEY_DEFAULT;
  CHECK(kp_suggest(&kpr, 9, &g), "suggest");
  CHECK(g.it_speed <= def.it_speed && g.it_speed <= slow_peak, "Intent speed %u: no stricter than the default %u, every press reaches it",
        g.it_speed, def.it_speed);
  CHECK(g.it_speed >= KP_IT_SPEED_MIN, "Intent speed %u stays at %d or more", g.it_speed, KP_IT_SPEED_MIN);
  CHECK(g.rt_up <= KP_RT_UP_MAX && g.it_lift == g.rt_up, "let-go %u (lift %u): no longer than the default 0.17 mm",
        g.rt_up, g.it_lift);
  CHECK(g.rt_down > KP_RT_UP_MAX, "the press side still follows the stroke (RT down %u)", g.rt_down);
  CHECK(g.top_dz + KP_TOP_GAP <= g.it_point, "top dead zone %u well under the intent point %u", g.top_dz, g.it_point);
  // A very slow presser: never below KP_IT_SPEED_MIN (a resting finger)
  for (int i = 0; i < 12; i++)
    kp_stroke(&kpr, 10, &t, 200, 60, 80, 30, 116);
  CHECK(kp_suggest(&kpr, 10, &g) && g.it_speed == KP_IT_SPEED_MIN, "slow presser: speed %u", g.it_speed);
  // A key that misfired keeps the stricter speed from its own presses
  kp_intent_press = true;
  for (int i = 0; i < 8; i++)
    kp_stroke(&kpr, 9, &t, 30, 3, 5, 3, 8);
  kp_intent_press = false;
  CHECK(kp_suggest(&kpr, 9, &g) && (g.flags & KP_SUGGEST_INTENT_STRICTER) && g.it_speed > def.it_speed,
        "misfiring key: stricter than the default (%u)", g.it_speed);
  CHECK(g.top_dz + KP_TOP_GAP <= g.it_point, "stricter point %u keeps the top dead zone %u under it", g.it_point, g.top_dz);
}

static void test_pair_socd(void) {
  kp_pair_t p = {.a = 1, .b = 2, .pending = 255};
  CHECK(kp_pair_socd(&p) == KP_SOCD_UNKNOWN, "too few changes");
  p.changes = 20;
  p.overlaps = 2;
  p.sum_overlap_ms = 20;
  CHECK(kp_pair_socd(&p) == KP_SOCD_NONE, "rare overlaps: none");
  p.overlaps = 10;
  p.sum_overlap_ms = 10 * 15;
  CHECK(kp_pair_socd(&p) == KP_SOCD_LAST, "short overlaps: last input");
  p.sum_overlap_ms = 10 * 80;
  CHECK(kp_pair_socd(&p) == KP_SOCD_DEEPER, "long overlaps: deeper key");
  p.b = 255;
  CHECK(kp_pair_socd(&p) == KP_SOCD_UNKNOWN, "unused pair");
}

static void test_intent_with_rapid_trigger(void) {
  // Intent Trigger and Rapid Trigger on the same key
  sim_t s;
  sim_init(&s, 73);
  s.rt_down = s.rt_up = 11; // 0.15 mm
  // A slow sink still has to reach the firm point
  sim_move(&s, 44, 400);
  CHECK(s.fired_at < 0, "IT+RT: slow sink above actuation did not fire");
  sim_move(&s, 0, 100);
  // A fast tap still fires at the shallow intent point
  sim_init(&s, 73);
  s.rt_down = s.rt_up = 11;
  sim_move(&s, 146, 12);
  CHECK(s.fired_at >= 0 && s.fired_at < 30, "IT+RT: fast tap fired early at %d", s.fired_at);
  // A SLOW rise of 0.25 mm lets go (Rapid Trigger needs no speed); Intent
  // Trigger alone would keep holding here. The press is a hold by then, so
  // the slow rise lets go at SOUL_HOLD_LIFT, not at rt_up (2.09 hold guard)
  sim_move(&s, 130, 1000);
  CHECK(!s.st.pressed, "IT+RT: slow rise of 16 let go");
  CHECK(s.released_at == 146 - SOUL_HOLD_LIFT, "IT+RT: held key let go after rising SOUL_HOLD_LIFT (at %d)", s.released_at);
  // A slow push back down presses again after rt_down
  s.fired_at = -1;
  sim_move(&s, 150, 1000);
  CHECK(s.st.pressed, "IT+RT: slow push down pressed again");
  CHECK(s.fired_at >= 130 + 11 && s.fired_at <= 130 + 13, "IT+RT: re-press after rt_down (at %d)", s.fired_at);
  // Back near the top: idle, and the next press needs Intent Trigger again
  sim_move(&s, 0, 20);
  CHECK(!s.st.pressed && s.st.phase == INTENT_IDLE, "IT+RT: back to idle");
  s.fired_at = -1;
  sim_move(&s, 44, 400);
  CHECK(s.fired_at < 0, "IT+RT: after idle a slow sink waits for the firm point again");
  // Separate let-go distance
  sim_init(&s, 73);
  s.rt_down = 11; s.rt_up = 30;
  sim_move(&s, 200, 15);
  sim_move(&s, 180, 500);
  CHECK(s.st.pressed, "IT+RT: rise of 20 < rt_up 30 holds");
  sim_move(&s, 165, 500);
  CHECK(!s.st.pressed && s.released_at >= 168 && s.released_at <= 171, "IT+RT: let go at rt_up 30 (at %d)", s.released_at);
  // Ultra Click with Rapid Trigger: fires at 0.10 mm, lets go by distance
  sim_init(&s, 73);
  s.k.flags |= SOUL_KEY_ULTRA;
  s.rt_down = s.rt_up = 6;
  sim_move(&s, 120, 10);
  CHECK(s.fired_at >= 0 && s.fired_at <= 20, "Ultra+RT fired at %d", s.fired_at);
  sim_move(&s, 100, 800);
  CHECK(!s.st.pressed, "Ultra+RT: slow rise let go");
  // rt_up 0 means "same as rt_down"
  sim_init(&s, 73);
  s.rt_down = 11; s.rt_up = 0;
  sim_move(&s, 200, 15);
  sim_move(&s, 180, 800);
  CHECK(!s.st.pressed && s.released_at == 200 - SOUL_HOLD_LIFT, "IT+RT: rt_up 0, held: a slow rise lets go at SOUL_HOLD_LIFT (at %d)", s.released_at);
  sim_init(&s, 73);
  s.rt_down = 11; s.rt_up = 0;
  sim_move(&s, 200, 15);
  sim_move(&s, 180, 40);
  CHECK(!s.st.pressed && s.released_at >= 187 && s.released_at <= 189, "IT+RT: rt_up 0 uses rt_down (at %d)", s.released_at);
}


// Lowest point mode: one key played through the effective settings, learning
typedef struct {
  intent_state_t st;
  soul_key_t user;
  lp_learned_t l;
  lp_key_t k;
  uint8_t ap, rt_down, rt_up;
  uint32_t t;
  uint8_t d;
  int fired_at;
  int fires;
  int changes; // scans in which lp_feed said that something learned changed
} lps_t;

static void lps_init(lps_t *s, uint8_t ap) {
  memset(s, 0, sizeof(*s));
  soul_key_t u = SOUL_KEY_DEFAULT;
  s->user = u;
  lp_reset_key(&s->k, &s->l);
  s->ap = ap;
  s->t = 1000;
}

static void lps_move(lps_t *s, int to, double ms) {
  int from = s->d;
  int steps = (int)(ms * 1000 / DT);
  if (steps < 1)
    steps = 1;
  for (int i = 1; i <= steps; i++) {
    soul_key_t eff;
    uint8_t firm;
    lp_effective_key(&s->user, &s->l, &s->k, &eff, &firm);
    int d = from + (to - from) * i / steps;
    s->t += DT;
    s->d = (uint8_t)d;
    const bool before = s->st.pressed;
    const uint8_t rt_up = lp_rt(&s->k, s->rt_up ? s->rt_up : s->rt_down);
    const bool now =
        intent_step_cfm(&s->st, &eff, firm, lp_rt(&s->k, s->rt_down), rt_up,
                        true, soul_dead_zone(&eff, s->d), s->d, s->t, false,
                        lp_confirm_us(&s->l));
    // (the let-go distance in use: Rapid Trigger's, or the lift's)
    s->changes += lp_feed(&s->k, &s->l, s->d, rt_up ? rt_up : (uint8_t)(eff.it_lift - 1), &s->st, s->t);
    if (!before && now) {
      s->fires++;
      if (s->fired_at < 0)
        s->fired_at = d;
    }
  }
}

// A press: down to `depth` in `ms_down`, hold, back up to 0
static void lps_press(lps_t *s, int depth, double ms_down, double ms_hold) {
  lps_move(s, depth, ms_down);
  lps_move(s, depth, ms_hold);
  lps_move(s, 0, ms_down);
  lps_move(s, 0, 20);
}

static void test_lowest_effective(void) {
  lp_learned_t l = LP_LEARNED_DEFAULT;
  soul_key_t u = SOUL_KEY_DEFAULT, e;
  u.bottom_dz = 3;
  u.it_lift = 9;
  uint8_t firm;
  lp_effective(&u, &l, 128, &e, &firm);
  CHECK(e.flags == (SOUL_KEY_INTENT | SOUL_KEY_PRINT), "lp flags %d", e.flags);
  CHECK(e.it_point == SOUL_ULTRA_POINT, "lp point = 0.10 mm (%d)", e.it_point);
  CHECK(e.it_speed == 6 && lp_confirm_us(&l) == INTENT_CONFIRM_US && e.top_dz == 0 && e.bottom_dz == 3 &&
            e.it_lift == 9, "lp keeps the user's let-go and bottom zone");
  CHECK(firm == LP_FIRM_DEFAULT, "lp firm 0.6 mm (%d)", firm);
  // 2.10: a low actuation point no longer caps the firm point
  lp_effective(&u, &l, 20, &e, &firm);
  CHECK(firm == LP_FIRM_DEFAULT, "lp firm not capped by a low actuation (%d)", firm);
  lp_effective(&u, &l, 3, &e, &firm);
  CHECK(firm == LP_FIRM_DEFAULT, "lp firm not capped by a low actuation (%d)", firm);
  l.firm = 0;
  lp_effective(&u, &l, 128, &e, &firm);
  CHECK(firm == LP_FIRM_MIN, "lp firm at least its least (%d)", firm);
  l.firm = LP_FIRM_DEFAULT;
  l.rest = 9;
  lp_effective(&u, &l, 128, &e, &firm);
  CHECK(e.it_point == 11 && e.top_dz == 9, "lp point just past the rest (%d/%d)",
        e.it_point, e.top_dz);
  l.rest = 200;
  CHECK(lp_point(&l) == LP_REST_MAX + 2, "lp rest capped");
}

// Eased movement (smoothstep, like a finger: speeds up, then slows down)
static void lps_ease(lps_t *s, int to, double ms) {
  const int from = s->d;
  int steps = (int)(ms * 1000 / DT);
  if (steps < 1)
    steps = 1;
  for (int i = 1; i <= steps; i++) {
    const double x = (double)i / steps;
    const double y = x * x * x * (10 - 15 * x + 6 * x * x);
    const double d = from + (to - from) * y;
    soul_key_t eff;
    uint8_t firm;
    lp_effective_key(&s->user, &s->l, &s->k, &eff, &firm);
    s->t += DT;
    s->d = (uint8_t)(d + 0.5);
    const bool before = s->st.pressed;
    const uint8_t rt_up = lp_rt(&s->k, s->rt_up ? s->rt_up : s->rt_down);
    const bool now =
        intent_step_cfm(&s->st, &eff, firm, lp_rt(&s->k, s->rt_down), rt_up,
                        true, soul_dead_zone(&eff, s->d), s->d, s->t, false,
                        lp_confirm_us(&s->l));
    // (the let-go distance in use: Rapid Trigger's, or the lift's)
    lp_feed(&s->k, &s->l, s->d, rt_up ? rt_up : (uint8_t)(eff.it_lift - 1), &s->st, s->t);
    if (!before && now) {
      s->fires++;
      if (s->fired_at < 0)
        s->fired_at = s->d;
    }
  }
}

static void lps_tap(lps_t *s, int depth, double ms_down, double ms_hold,
                    double ms_up) {
  lps_ease(s, depth, ms_down);
  lps_move(s, depth, ms_hold);
  lps_ease(s, 0, ms_up);
  lps_move(s, 0, 30);
}

static void test_lowest_fires_low_and_loosens(void) {
  lps_t s;
  lps_init(&s, 128);
  // Deliberate presses: 2 mm in 10 ms (about 13 units/ms), always deep
  for (int i = 0; i < 32; i++) {
    s.fired_at = -1;
    lps_press(&s, 128, 10, 40);
    CHECK(s.fired_at >= SOUL_ULTRA_POINT && s.fired_at <= 20,
          "lp deliberate press fires low (%d)", s.fired_at);
  }
  CHECK(s.k.presses == 32 && s.k.misclicks == 0,
        "lp presses %d misclicks %d", s.k.presses, s.k.misclicks);
  // 3.4: clean play tends lower. Nothing the key did speaks against it, so
  // every kind goes down a step per LP_LOWER_AFTER clean presses, to its
  // least (until 3.3 a clean key stayed at its start)
  for (int i = 0; i < 2000; i++)
    lps_press(&s, 128, 10, 40);
  CHECK(s.l.speed == LP_SPEED_MIN && s.l.firm == LP_FIRM_MIN,
        "lp clean play: the speed step and the firm point reach their least (%d/%d)",
        s.l.speed, s.l.firm);
  CHECK(s.k.misclicks == 0, "lp: no misclicks on clean play");
  // The first step lower comes after exactly LP_LOWER_AFTER clean presses,
  // fast or slow, one step of each kind
  lps_init(&s, 128);
  for (int i = 0; i < LP_LOWER_AFTER - 1; i++)
    lps_press(&s, 128, 10, 40);
  CHECK(s.l.speed == LP_SPEED_DEFAULT && s.l.firm == LP_FIRM_DEFAULT,
        "lp: nothing moves for %d clean presses (%d/%d)", LP_LOWER_AFTER - 1,
        s.l.speed, s.l.firm);
  lps_press(&s, 128, 10, 40);
  // (4.0: and the let-go distance, with or without Rapid Trigger)
  CHECK(s.l.speed == LP_SPEED_DEFAULT - 1 && s.l.firm == LP_FIRM_DEFAULT - LP_FIRM_STEP &&
            s.k.changed == (LP_CHG_LOOSER | LP_CHG_FIRM_SHALLOWER | LP_CHG_RT_FINER),
        "lp: then one step lower of each kind (%d/%d, changed %02x)", s.l.speed, s.l.firm,
        s.k.changed);
  lps_init(&s, 128);
  for (int i = 0; i < LP_LOWER_AFTER; i++)
    lps_press(&s, 160, 200, 40);
  CHECK(s.l.speed == LP_SPEED_DEFAULT - 1 && s.l.firm == LP_FIRM_DEFAULT - LP_FIRM_STEP,
        "lp: clean slow presses count the same (%d/%d)", s.l.speed, s.l.firm);
  // A key that is stricter than its start (by hand here) comes back a step
  // after LP_QUIET clean presses, as up to 3.3, and not sooner
  lps_init(&s, 128);
  s.l.speed = 6;
  s.l.firm = LP_FIRM_DEFAULT + 2 * LP_FIRM_STEP;
  for (int i = 0; i < (int)LP_QUIET - 1; i++)
    lps_press(&s, 128, 10, 40);
  CHECK(s.l.speed == 6 && s.l.firm == LP_FIRM_DEFAULT + 2 * LP_FIRM_STEP,
        "4.0: a strict key stays for %u clean presses (%d/%d)", LP_QUIET - 1, s.l.speed, s.l.firm);
  lps_press(&s, 128, 10, 40);
  CHECK(s.l.speed == 5 && s.l.firm == LP_FIRM_DEFAULT + LP_FIRM_STEP &&
            !s.k.probe[LP_K_SPEED] && !s.k.probe[LP_K_FIRM],
        "4.0: a strict key steps lower after %u clean presses (%d/%d)", LP_QUIET,
        s.l.speed, s.l.firm);
  // ... whatever it has seen (a brush at 9 units/ms would hold a key under
  // its start)
  s.k.more.ev[LP_K_SPEED] = 9;
  s.k.more.ev[LP_K_FIRM] = LP_FIRM_MAX;
  for (int i = 0; i < (int)LP_QUIET; i++)
    lps_press(&s, 128, 10, 40);
  CHECK(s.l.speed == 4 && s.l.firm == LP_FIRM_DEFAULT,
        "4.0: back towards its start whatever it has seen (%d/%d)", s.l.speed, s.l.firm);
}

static void lps_init_reach(lps_t *s, uint8_t ap);

// 3.4: what the key did that was no press stops the steps lower
static void test_34_evidence(void) {
  lps_t s;
  // A finger that sinks slowly to 0.38 mm (24) and comes back, now and then,
  // never firing: the firm point comes down, but stays LP_SINK_GAP under it
  lps_init(&s, 128);
  int fired = 0;
  for (int i = 0; i < 3000; i++) {
    lps_press(&s, 160, 12, 40);
    if (i % 20 == 19) {
      const int before = s.fires;
      lps_move(&s, 24, 300);
      lps_move(&s, 24, 200);
      lps_move(&s, 0, 300);
      lps_move(&s, 0, 30);
      fired += s.fires - before;
    }
  }
  CHECK(fired == 0, "3.4: the sinks never fired (%d)", fired);
  // (what was seen fades a unit between two sinks, so the gap can be one less)
  CHECK(s.l.firm >= 24 + LP_SINK_GAP - 1 && s.l.firm < 24 + LP_SINK_GAP + LP_FIRM_STEP &&
            s.k.more.ev[LP_K_FIRM] >= 23,
        "3.4: the firm point stops %d over a 24 deep sink (%d, seen %d)", LP_SINK_GAP,
        s.l.firm, s.k.more.ev[LP_K_FIRM]);
  CHECK(s.l.speed == LP_SPEED_MIN, "3.4: slow sinks do not hold the speed step (%d)", s.l.speed);
  // The sinks stop: what was seen fades, a unit per LP_FADE_FIRM presses, and
  // the firm point follows it down
  for (int i = 0; i < 3 * LP_FADE_FIRM; i++)
    lps_press(&s, 160, 12, 40);
  CHECK(s.k.more.ev[LP_K_FIRM] <= 22 && s.l.firm <= 24 + LP_SINK_GAP - 1,
        "3.4: without sinks it tries lower again (%d, seen %d)", s.l.firm, s.k.more.ev[LP_K_FIRM]);
  // Brushes that do not fire (a reach key at limit 8, brushes to 0.44 mm
  // peaking at 7 units/ms; deeper than rest movement, so the top dead zone
  // does not take them): the speed step stays over them
  lps_init_reach(&s, 128);
  fired = 0;
  for (int i = 0; i < 1500; i++) {
    lps_press(&s, 160, 12, 40);
    if (i % 20 == 19) {
      const int before = s.fires;
      lps_ease(&s, 28, 7.5);
      lps_ease(&s, 0, 7.5);
      lps_move(&s, 0, 30);
      fired += s.fires - before;
    }
  }
  // (what was seen fades a unit between two brushes: 7 is as low as it gets)
  CHECK(fired == 0 && lp_speed_limit(&s.l) >= 7 && s.k.more.ev[LP_K_SPEED] >= 6,
        "3.4: brushes at 7 units/ms keep the limit over them (%d, fired %d, seen %d)",
        lp_speed_limit(&s.l), fired, s.k.more.ev[LP_K_SPEED]);
  CHECK(s.l.firm >= 28 + LP_SINK_GAP - 1 && s.l.rest == 0,
        "3.4: and the firm point under them (%d, rest %d)", s.l.firm, s.l.rest);
  // Shallow slow ones (to 0.31 mm) are the top dead zone's, as before: it
  // grows over them and they stay out of sight. Each time it fades and one
  // shows again, the key must not fire on its tail more than now and then
  lps_init_reach(&s, 128);
  fired = 0;
  for (int i = 0; i < 3000; i++) {
    lps_press(&s, 160, 12, 40);
    if (i % 20 == 19) {
      const int before = s.fires;
      lps_ease(&s, 20, 5);
      lps_ease(&s, 0, 5);
      lps_move(&s, 0, 30);
      fired += s.fires - before;
    }
  }
  printf("3.4 evidence: 150 shallow brushes in 3,000 presses on a reach key: fired %d, limit %d, rest %d\n",
         fired, lp_speed_limit(&s.l), s.l.rest);
  CHECK(fired <= 4, "3.4: shallow brushes under a fading dead zone fired %d of 150", fired);
}

// 3.4: a misclick after a step lower takes that step back at once, and the
// key is more careful with that kind from then on
static void test_34_probe(void) {
  lps_t s;
  lps_init(&s, 128);
  for (int i = 0; i < LP_LOWER_AFTER; i++)
    lps_tap(&s, 160, 14, 40, 14);
  CHECK(s.l.speed == LP_SPEED_DEFAULT - 1 && s.k.probe[LP_K_SPEED] == LP_PROBE,
        "3.4: a step lower is on trial (%d, %d)", s.l.speed, s.k.probe[LP_K_SPEED]);
  // (the trial over: still under its start, where one misclick is enough)
  for (int i = 0; i < 2 * LP_PROBE; i++)
    lps_tap(&s, 160, 14, 40, 14);
  s.l.speed = LP_SPEED_DEFAULT - 1;
  s.k.run[LP_K_SPEED] = 0;
  CHECK(s.k.probe[LP_K_SPEED] != LP_PROBE || s.l.speed == LP_SPEED_DEFAULT - 1,
        "3.4: trial state (%d)", s.k.probe[LP_K_SPEED]);
  // One brush fires at the lower limit: back up at once (one misclick, not
  // two), and the next step lower needs four times the run
  const int f = s.fires;
  lps_ease(&s, 20, 5);
  lps_ease(&s, 0, 5);
  lps_move(&s, 0, 30);
  CHECK(s.fires == f + 1 && s.k.misclicks == 1 && s.l.speed == LP_SPEED_DEFAULT &&
            (s.k.more.back & 3) == 1 && s.k.changed == LP_CHG_STRICTER,
        "3.4: one misclick on trial takes the step back (%d, back %d)", s.l.speed,
        s.k.more.back & 3);
  int n = 0;
  while (s.l.speed == LP_SPEED_DEFAULT && n < 2000) {
    lps_tap(&s, 160, 14, 40, 14);
    n++;
  }
  // (what the brush showed, 8 units/ms, has to fade under the next limit, 5,
  // first: that is what takes the time here)
  CHECK(n > 4 * LP_LOWER_AFTER - 4 && n <= 4 * LP_FADE_SPEED,
        "3.4: the next step lower comes later (%d presses)", n);
  // A step lower that holds for as long as it took to earn makes the key less
  // careful again
  CHECK((s.k.more.back & 3) == 1, "3.4: still careful right after the step (%d)",
        s.k.more.back & 3);
  for (int i = 0; i < 4 * LP_PROBE; i++)
    lps_tap(&s, 160, 14, 40, 14);
  CHECK((s.k.more.back & 3) == 0, "3.4: a step that held: back %d", s.k.more.back & 3);
  // Never more careful than LP_BACK_MAX
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  for (int i = 0; i < 40; i++) {
    lps_ease(&s, 20, 5);
    lps_ease(&s, 0, 5);
    lps_move(&s, 0, 30);
  }
  CHECK((s.k.more.back & 3) <= LP_BACK_MAX && (s.k.more.back & 3) >= 1,
        "3.4: back stays in its bounds (%d)", s.k.more.back & 3);
}

// 3.4: Rapid Trigger is learned too
static void test_34_rapid_trigger(void) {
  lps_t s;
  // Rapid Trigger off for the key: stays off (4.0: what is learned then is
  // the lift that lets the key go, test_40_lift)
  lps_init(&s, 128);
  for (int i = 0; i < 200; i++)
    lps_press(&s, 160, 12, 40);
  CHECK(lp_rt(&s.k, 0) == 0, "3.4: Rapid Trigger off stays off (%d)", lp_rt(&s.k, 0));
  // On, 0.17 mm (11): steady presses take it finer, a unit per run, down to
  // its least
  lps_init(&s, 128);
  s.rt_down = s.rt_up = 11;
  for (int i = 0; i < LP_LOWER_AFTER; i++)
    lps_press(&s, 160, 12, 40);
  CHECK(s.k.more.rt == -1 && lp_rt(&s.k, 11) == 10 && (s.k.changed & LP_CHG_RT_FINER),
        "3.4: one unit finer after %d clean presses (%d)", LP_LOWER_AFTER, s.k.more.rt);
  for (int i = 0; i < 600; i++)
    lps_press(&s, 160, 12, 40);
  CHECK(lp_rt(&s.k, 11) == LP_RT_MIN && s.k.misclicks == 0,
        "3.4: a steady key reaches the finest Rapid Trigger (%d)", lp_rt(&s.k, 11));
  // The profile's own distance moves it too: what is learned is added
  CHECK(lp_rt(&s.k, 20) == 20 + s.k.more.rt && lp_rt(&s.k, 2) == LP_RT_MIN,
        "3.4: learned on top of the key's own (%d)", lp_rt(&s.k, 20));
  // A finger that bounces: down to 200, back up 6 and down again within the
  // first moments of every press. Rapid Trigger stays a third of that over it
  // (2) and the key never lets go by itself
  lps_init(&s, 128);
  s.rt_down = s.rt_up = 11;
  int extra = 0;
  for (int i = 0; i < 1200; i++) {
    const int before = s.fires;
    lps_move(&s, 200, 12);
    lps_move(&s, 194, 3);
    lps_move(&s, 200, 3);
    lps_move(&s, 200, 40);
    lps_move(&s, 0, 12);
    lps_move(&s, 0, 20);
    extra += s.fires - before - 1;
  }
  CHECK(extra == 0, "3.4: the bounce never let the key go (%d)", extra);
  CHECK(lp_rt(&s.k, 11) == 6 + 2 && s.k.more.ev[LP_K_RT] == 6,
        "3.4: Rapid Trigger stays 2 over a bounce of 6 (%d, seen %d)",
        lp_rt(&s.k, 11), s.k.more.ev[LP_K_RT]);
  // The margin is a third of the rise, 1 to LP_RT_GAP: the 2 units of a still
  // finger and the sensor leave a key set to 4 at 4, a bounce of 12 asks for 15
  {
    lp_key_t kk;
    lp_learned_t ll;
    lp_reset_key(&kk, &ll);
    lp_more_t m = {.ev = {0, 0, 2}};
    lp_load(&kk, &m);
    const int small = lp_rt(&kk, 4), least = lp_rt(&kk, 1);
    m.ev[LP_K_RT] = 12;
    lp_load(&kk, &m);
    CHECK(small == 4 && least == 3 && lp_rt(&kk, 4) == 12 + LP_RT_GAP,
          "4.0: the margin over a rise of 2 is 1, over 12 it is %d (%d, %d, %d)", LP_RT_GAP,
          small, least, lp_rt(&kk, 4));
  }
  // Too fine for a bounce it has not seen before (learned by hand here): the
  // key lets go and presses again at once. That is caught, and the second
  // time it is made wider
  lps_init(&s, 128);
  s.rt_down = s.rt_up = 11;
  s.k.more.rt = -8;
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  int8_t rt0 = s.k.more.rt;
  int flutters = 0;
  for (int i = 0; i < 6; i++) {
    const int before = s.fires;
    lps_move(&s, 200, 12);
    lps_move(&s, 192, 3);
    lps_move(&s, 200, 3);
    lps_move(&s, 200, 40);
    lps_move(&s, 0, 12);
    lps_move(&s, 0, 20);
    flutters += s.fires - before - 1;
  }
  CHECK(flutters == 1 && s.k.more.rt > rt0 && lp_rt(&s.k, 11) >= 8 + 2 &&
            (s.k.more.back >> 4) == 1,
        "3.4: a bounce of 8 let it go %d time, then Rapid Trigger was wider (%d -> %d)",
        flutters, rt0, s.k.more.rt);
  CHECK(s.k.misclicks == 0, "3.4: that is no misclick of the press (%d)", s.k.misclicks);
  // A deliberate second press 60 ms later is no bounce
  lps_init(&s, 128);
  s.rt_down = s.rt_up = 11;
  for (int i = 0; i < 100; i++) {
    lps_move(&s, 200, 12);
    lps_move(&s, 200, 40);
    lps_move(&s, 150, 8);
    lps_move(&s, 150, 60);
    lps_move(&s, 200, 8);
    lps_move(&s, 200, 40);
    lps_move(&s, 0, 12);
    lps_move(&s, 0, 20);
  }
  CHECK(s.k.more.rt < 0 && !(s.k.once & (1u << LP_K_RT)),
        "3.4: slow double presses are not taken for bounces (%d)", s.k.more.rt);
  // Nor is a second press right after a rise of 1 mm, however quick it is and
  // however short: no let-go distance would have held that one (the delay
  // test's strokes, which made the 4.0 learner let go 0.5 mm late)
  lps_init(&s, 128);
  s.rt_down = s.rt_up = 11;
  for (int i = 0; i < 100; i++) {
    lps_move(&s, 200, 12);
    lps_move(&s, 200, 40);
    lps_move(&s, 136, 5);
    lps_move(&s, 190, 5);
    lps_move(&s, 190, 3);
    lps_move(&s, 0, 12);
    lps_move(&s, 0, 20);
  }
  CHECK(s.k.more.rt <= 0 && !s.k.more.ev[LP_K_RT] && !(s.k.once & (1u << LP_K_RT)) &&
            lp_rt(&s.k, 11) <= 11,
        "4.0: a quick second press after a rise of 1 mm is no bounce (%d, seen %d, lets go after %d)",
        s.k.more.rt, s.k.more.ev[LP_K_RT], lp_rt(&s.k, 11));
  // What was kept on the keyboard comes back into a key after a reset
  lp_key_t k;
  lp_learned_t l;
  lp_reset_key(&k, &l);
  const lp_more_t m = {.rt = -5, .depth = 180, .back = 0x15};
  lp_load(&k, &m);
  CHECK(k.more.rt == -5 && k.depth_x16 == 180 * 16 && k.depth_n >= 4 && lp_rt(&k, 11) == 6,
        "3.4: lp_load (%d, %d)", k.more.rt, k.depth_x16);
  const lp_more_t bad = {.rt = LP_RT_LOW - 1, .depth = 0, .back = 0};
  lp_load(&k, &bad);
  CHECK(k.more.rt == 0, "3.4: a value it never writes is not used (%d)", k.more.rt);
  // 4.0: the scan that sees a bounce says so itself (the firmware puts the
  // values of a locked profile back only when it is told of a change, and
  // saves only then: a locked key's let-go distance went on growing)
  {
    lps_t b;
    lps_init(&b, 128);
    b.rt_down = b.rt_up = 11;
    lps_move(&b, 200, 12);
    const int before = b.changes;
    lps_move(&b, 194, 3);
    lps_move(&b, 200, 3);
    CHECK(b.k.more.ev[LP_K_RT] == 6 && b.changes > before && b.st.pressed,
          "4.0: a bounce is told as a change in the scan that sees it (seen %d, %d)",
          b.k.more.ev[LP_K_RT], b.changes - before);
    // A bounce is quick: the same rise over 30 ms and back is the finger
    lps_init(&b, 128);
    b.rt_down = b.rt_up = 11;
    for (int i = 0; i < 50; i++) {
      lps_move(&b, 200, 12);
      lps_move(&b, 193, 30);
      lps_move(&b, 200, 30);
      lps_move(&b, 200, 40);
      lps_move(&b, 0, 12);
      lps_move(&b, 0, 20);
    }
    CHECK(!b.k.more.ev[LP_K_RT] && lp_rt(&b.k, 11) <= 11,
          "4.0: a slow lift that did not let go is no bounce (seen %d, lets go after %d)",
          b.k.more.ev[LP_K_RT], lp_rt(&b.k, 11));
    // ... and small: a rise of 35 that a wide distance kept down
    lps_init(&b, 128);
    b.rt_down = b.rt_up = 40;
    for (int i = 0; i < 20; i++) {
      lps_move(&b, 200, 12);
      lps_move(&b, 165, 4);
      lps_move(&b, 200, 4);
      lps_move(&b, 200, 40);
      lps_move(&b, 0, 12);
      lps_move(&b, 0, 20);
    }
    CHECK(!b.k.more.ev[LP_K_RT], "4.0: a rise of 35 is no bounce (seen %d)", b.k.more.ev[LP_K_RT]);
  }
  // 4.0: a key set wide (0.63 mm) learns its way down to the finest
  // distance, and what it learned is still there after a power cycle (it
  // stopped being loaded past -29, and at -128 it would have wrapped)
  {
    lps_t w;
    lps_init(&w, 128);
    w.rt_down = w.rt_up = 40;
    for (int i = 0; i < 40000 && lp_rt(&w.k, 40) > LP_RT_MIN; i++)
      lps_press(&w, 200, 12, 40);
    const int8_t learned = w.k.more.rt;
    lp_key_t again;
    lp_learned_t ll;
    lp_reset_key(&again, &ll);
    lp_load(&again, &w.k.more);
    CHECK(lp_rt(&w.k, 40) == LP_RT_MIN && learned == LP_RT_MIN - 40 && again.more.rt == learned,
          "4.0: let-go 40 learns down to %d and is kept (%d, loaded %d)", LP_RT_MIN, learned,
          again.more.rt);
    w.k.more.rt = LP_RT_LOW;
    w.rt_down = w.rt_up = 200;
    for (int i = 0; i < 200; i++)
      lps_press(&w, 250, 12, 40);
    CHECK(w.k.more.rt == LP_RT_LOW, "4.0: the learned let-go never wraps (%d)", w.k.more.rt);
  }
}

// 4.0: the values a key plays with stay clear of what it has seen, before
// any of it fires the key
static void test_40_floors(void) {
  lps_t s;
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  s.l.firm = LP_FIRM_MIN;
  soul_key_t eff;
  uint8_t firm;
  lp_effective_key(&s.user, &s.l, &s.k, &eff, &firm);
  CHECK(firm == LP_FIRM_MIN, "4.0: nothing seen, the firm point is the learned one (%d)", firm);
  // A finger sinks to 0.16 mm and comes back: under the firm point. Then to
  // 0.25 mm, which is past the learned point, and to 0.36 mm
  const int depth[3] = {10, 16, 23};
  for (int i = 0; i < 3; i++) {
    lps_move(&s, depth[i], 300);
    lps_move(&s, 0, 300);
    lps_move(&s, 0, 30);
    lp_effective_key(&s.user, &s.l, &s.k, &eff, &firm);
    CHECK(s.fires == 8 && firm == depth[i] + LP_SINK_GAP && s.l.firm == LP_FIRM_MIN,
          "4.0: a sink of %d seen, the firm point in use is %d over it (%d, learned %d, fires %d)",
          depth[i], LP_SINK_GAP, firm, s.l.firm, s.fires - 8);
  }
  CHECK(s.k.misclicks == 0, "4.0: no misclick was needed (%d)", s.k.misclicks);
  // Without the key (the profile's other users of these values): as learned
  lp_effective(&s.user, &s.l, 128, &eff, &firm);
  CHECK(firm == LP_FIRM_MIN, "4.0: lp_effective knows nothing of the key (%d)", firm);
  // Only up to where the firm point starts: past that it takes a misclick
  s.k.more.ev[LP_K_FIRM] = LP_FIRM_MAX;
  lp_effective_key(&s.user, &s.l, &s.k, &eff, &firm);
  CHECK(firm == LP_FIRM_DEFAULT, "4.0: what was seen holds it at its start at most (%d)", firm);
  s.l.firm = LP_FIRM_DEFAULT + LP_FIRM_STEP;
  lp_effective_key(&s.user, &s.l, &s.k, &eff, &firm);
  CHECK(firm == LP_FIRM_DEFAULT + LP_FIRM_STEP, "4.0: a deeper learned point stays (%d)", firm);
  // What was seen is kept on the keyboard, and comes back with lp_load
  lps_init(&s, 128);
  const lp_more_t m = {.rt = 0, .depth = 0, .back = 0, .ev = {7, 20, 6}};
  lp_load(&s.k, &m);
  s.l.firm = LP_FIRM_MIN;
  lp_effective_key(&s.user, &s.l, &s.k, &eff, &firm);
  CHECK(firm == 20 + LP_SINK_GAP && lp_rt(&s.k, 5) == 6 + 2,
        "4.0: loaded, it holds the values again (%d, %d)", firm, lp_rt(&s.k, 5));
  const lp_more_t bad = {.rt = 0, .depth = 0, .back = 0, .ev = {200, 20, 6}};
  lp_load(&s.k, &bad);
  CHECK(s.k.more.ev[LP_K_FIRM] == 0 && s.k.more.ev[LP_K_RT] == 0,
        "4.0: values it never writes are not used");
  // It fades: the deepest sink a unit every LP_FADE_FIRM presses
  lps_init(&s, 128);
  s.k.more.ev[LP_K_FIRM] = 20;
  s.k.more.ev[LP_K_SPEED] = 12;
  for (int i = 0; i < LP_FADE_FIRM; i++)
    lps_press(&s, 160, 12, 40);
  CHECK(s.k.more.ev[LP_K_FIRM] == 19 && s.k.more.ev[LP_K_SPEED] == 12 - LP_FADE_FIRM / LP_FADE_SPEED,
        "4.0: what was seen fades (%d, %d)", s.k.more.ev[LP_K_FIRM], s.k.more.ev[LP_K_SPEED]);
  CHECK(s.l.firm >= 19 + LP_SINK_GAP && s.l.firm < 19 + LP_SINK_GAP + LP_FIRM_STEP,
        "4.0: the learned firm point stopped over it (%d)", s.l.firm);
}

// 4.0: a locked profile learns nothing, and is on the way to nothing
static void test_40_locked(void) {
  lps_t s;
  lps_init(&s, 128);
  lp_lock(&s.k, true);
  for (int i = 0; i < LP_LOWER_AFTER + 8; i++)
    lps_press(&s, 160, 12, 40);
  // (a brush, which an unlocked key would remember)
  lps_move(&s, 30, 2);
  lps_move(&s, 0, 2);
  lps_move(&s, 0, 30);
  const lp_more_t none = {0};
  CHECK(s.l.speed == LP_SPEED_DEFAULT && s.l.firm == LP_FIRM_DEFAULT &&
            !memcmp(&s.k.more, &none, sizeof(none)) && s.k.presses >= LP_LOWER_AFTER + 8 &&
            !s.k.run[0] && !s.k.run[1] && !s.k.run[2] && !s.k.probe[0] && !s.k.probe[1] &&
            !s.k.probe[2] && !s.changes,
        "4.0: locked, a key counts and learns nothing (step %d, firm %d, runs %d %d %d, trials %d %d %d, changes %d)",
        s.l.speed, s.l.firm, s.k.run[0], s.k.run[1], s.k.run[2], s.k.probe[0], s.k.probe[1],
        s.k.probe[2], s.changes);
  lp_lock(&s.k, false);
  for (int i = 0; i < LP_LOWER_AFTER; i++)
    lps_press(&s, 160, 12, 40);
  CHECK(s.l.speed == LP_SPEED_DEFAULT - 1 && s.changes > 0,
        "4.0: unlocked, it steps lower after a run of its own (step %d)", s.l.speed);
}

// 4.0: the let-go distance is learned without Rapid Trigger too (the lift),
// and the quick lift no longer wants the key's press speed
static void test_40_lift(void) {
  lps_t s;
  soul_key_t eff;
  uint8_t firm;
  lps_init(&s, 128);
  lp_effective_key(&s.user, &s.l, &s.k, &eff, &firm);
  CHECK(eff.it_lift == 8 && (eff.flags & SOUL_KEY_LIFT), "4.0: the lift starts as the key's own (%d)",
        eff.it_lift);
  for (int i = 0; i < LP_LOWER_AFTER; i++)
    lps_press(&s, 160, 12, 40);
  lp_effective_key(&s.user, &s.l, &s.k, &eff, &firm);
  CHECK(s.k.more.rt == -1 && eff.it_lift == 7, "4.0: a unit finer after %d clean presses (%d)",
        LP_LOWER_AFTER, eff.it_lift);
  for (int i = 0; i < 400; i++)
    lps_press(&s, 160, 12, 40);
  lp_effective_key(&s.user, &s.l, &s.k, &eff, &firm);
  CHECK(eff.it_lift == LP_RT_MIN + 1 && s.k.misclicks == 0,
        "4.0: a steady key reaches the finest lift (%d)", eff.it_lift);
  // A finger that bounces 6 at the bottom of every press: the lift stays
  // over it, and the key never lets go by itself (until 3.3: twice a press)
  lps_init(&s, 128);
  int extra = 0;
  for (int i = 0; i < 600; i++) {
    const int before = s.fires;
    lps_move(&s, 200, 12);
    lps_move(&s, 194, 1);
    lps_move(&s, 200, 1);
    lps_move(&s, 200, 40);
    lps_move(&s, 0, 12);
    lps_move(&s, 0, 20);
    extra += s.fires - before - 1;
  }
  lp_effective_key(&s.user, &s.l, &s.k, &eff, &firm);
  CHECK(extra == 0 && eff.it_lift == 6 + 2 + 1 && s.k.more.ev[LP_K_RT] == 6,
        "4.0: the lift stays over a bounce of 6 (%d, seen %d, extra presses %d)", eff.it_lift,
        s.k.more.ev[LP_K_RT], extra);
  // A key that brushes made strict (limit 12 units/ms) lets go on a quick
  // lift of 8 units/ms all the same: with lp_effective_key within the lift
  // and a reading or two, without only at the floor
  for (int pass = 0; pass < 2; pass++) {
    lps_init(&s, 128);
    s.l.speed = LP_SPEED_MAX;
    int let_go_at = -1;
    for (int phase = 0; phase < 3 && let_go_at < 0; phase++) {
      const int from = s.d, to = phase == 0 ? 200 : phase == 1 ? 200 : 0;
      const int steps = phase == 0 ? 20 : phase == 1 ? 80 : 50;
      for (int i = 1; i <= steps; i++) {
        if (pass)
          lp_effective_key(&s.user, &s.l, &s.k, &eff, &firm);
        else
          lp_effective(&s.user, &s.l, 128, &eff, &firm);
        s.t += DT;
        s.d = (uint8_t)(from + (to - from) * i / steps);
        const bool before = s.st.pressed;
        const bool now = intent_step_cfm(&s.st, &eff, firm, 0, 0, true, soul_dead_zone(&eff, s.d),
                                         s.d, s.t, false, lp_confirm_us(&s.l));
        if (before && !now && let_go_at < 0)
          let_go_at = s.d;
      }
    }
    if (pass)
      CHECK(let_go_at >= 200 - 8 - 16, "4.0: a strict key lets go on a quick lift (at %d)", let_go_at);
    else
      CHECK(let_go_at < 100, "until 3.3 it waited for the press speed (at %d)", let_go_at);
  }
}

// 4.0: a key outside Lowest point mode (a plain actuation point, with or
// without Rapid Trigger), played as the firmware plays it
typedef struct {
  lp_key_t k;
  lp_learned_t l;
  soul_key_t user;
  soul_speed_t sp;
  uint8_t own, rt_own, d, ext;
  bool pressed, lifted;
  uint32_t t, down_us;
  int fires, fired_at;
} lpp_t;

static void lpp_init(lpp_t *s, uint8_t own, uint8_t rt_own) {
  memset(s, 0, sizeof(*s));
  const soul_key_t u = {.flags = 0, .top_dz = 0, .bottom_dz = 0, .it_speed = 6, .it_point = 8, .it_lift = 8};
  s->user = u;
  lp_reset_key(&s->k, &s->l);
  s->own = own;
  s->rt_own = rt_own;
  s->t = 1000;
  s->fired_at = -1;
}

static void lpp_move(lpp_t *s, int to, double ms) {
  const int from = s->d;
  int steps = (int)(ms * 1000 / DT);
  if (steps < 1)
    steps = 1;
  for (int i = 1; i <= steps; i++) {
    soul_key_t eff;
    const uint8_t point = lp_plain(&s->user, &s->l, &s->k, s->own, &eff);
    const uint8_t rt = lp_rt(&s->k, s->rt_own);
    s->t += DT;
    s->d = (uint8_t)(from + (to - from) * i / steps);
    const int32_t speed = soul_speed_feed(&s->sp, s->d, s->t);
    const uint8_t d = soul_dead_zone(&eff, s->d);
    const bool before = s->pressed;
    const uint8_t hyst = point / 2 < 6 ? point / 2 : 6;
    if (!rt) {
      s->pressed = s->pressed ? d + hyst > point : d >= point;
    } else if (d + hyst <= point) {
      s->pressed = s->lifted = false;
    } else if (s->pressed) {
      if (d > s->ext)
        s->ext = d;
      if (s->ext - d > rt) {
        s->pressed = false;
        s->lifted = true;
        s->ext = d;
      }
    } else if (s->lifted) {
      if (d < s->ext)
        s->ext = d;
      if (d - s->ext > rt)
        s->pressed = true, s->ext = d;
    } else if (d >= point) {
      s->pressed = true;
      s->ext = d;
    }
    if (s->pressed && !before) {
      s->down_us = s->t;
      s->fires++;
      if (s->fired_at < 0)
        s->fired_at = s->d;
    }
    lp_feed_plain(&s->k, &s->l, s->d, s->own, rt, s->pressed, speed, s->t - s->down_us, s->t);
  }
}

static void lpp_press(lpp_t *s, int depth, double ms_down, double ms_hold) {
  lpp_move(s, depth, ms_down);
  lpp_move(s, depth, ms_hold);
  lpp_move(s, 0, ms_down);
  lpp_move(s, 0, 20);
}

static void test_40_plain(void) {
  lpp_t s;
  soul_key_t eff;
  // Where it starts: the learner's start (0.6 mm), or the key's own point
  // when that is lower
  lpp_init(&s, 128, 0);
  CHECK(lp_plain(&s.user, &s.l, &s.k, 128, &eff) == LP_FIRM_DEFAULT && !(eff.flags & SOUL_KEY_INTENT),
        "4.0 plain: starts at 0.6 mm (%d)", lp_plain(&s.user, &s.l, &s.k, 128, &eff));
  lpp_init(&s, 20, 0);
  CHECK(lp_plain(&s.user, &s.l, &s.k, 20, &eff) == 20, "4.0 plain: or at its own lower point (%d)",
        lp_plain(&s.user, &s.l, &s.k, 20, &eff));
  lpp_press(&s, 160, 12, 40);
  CHECK(s.fired_at == 20 + 0 || (s.fired_at > 20 && s.fired_at <= 20 + 8),
        "4.0 plain: fires at its point (%d)", s.fired_at);
  CHECK(s.l.firm == LP_FIRM_DEFAULT && s.k.presses == 1,
        "4.0 plain: one press at its own point moves nothing it learned (%d)", s.l.firm);
  // ...but its step lower starts from that point, not from the learner's
  // start (or 192 clean presses would pass before the key went any lower)
  for (int i = 1; i < LP_LOWER_AFTER; i++)
    lpp_press(&s, 160, 12, 40);
  CHECK(s.l.firm == 20 - LP_FIRM_STEP && lp_plain(&s.user, &s.l, &s.k, 20, &eff) == 20 - LP_FIRM_STEP,
        "4.0 plain: the step lower starts from its own point (%d)", s.l.firm);
  // Set lower afterwards: it follows at once; set higher: what it learned
  CHECK(lp_plain(&s.user, &s.l, &s.k, 10, &eff) == 10 && lp_plain(&s.user, &s.l, &s.k, 60, &eff) == 17,
        "4.0 plain: a key set lower afterwards follows (%d, %d)", lp_plain(&s.user, &s.l, &s.k, 10, &eff),
        lp_plain(&s.user, &s.l, &s.k, 60, &eff));
  // A key set under the learner's least (0.2 mm) plays at its own point,
  // however much it learns
  lpp_init(&s, 6, 0);
  CHECK(lp_plain(&s.user, &s.l, &s.k, 6, &eff) == 6, "4.0 plain: a key set to 0.1 mm plays there (%d)",
        lp_plain(&s.user, &s.l, &s.k, 6, &eff));
  for (int i = 0; i < 200; i++)
    lpp_press(&s, 160, 12, 40);
  CHECK(lp_plain(&s.user, &s.l, &s.k, 6, &eff) == 6 && s.l.firm == LP_FIRM_MIN && s.fired_at <= 6 + 8,
        "4.0 plain: and stays there (%d, learned %d, fired at %d)", lp_plain(&s.user, &s.l, &s.k, 6, &eff),
        s.l.firm, s.fired_at);
  // Never deeper than its owner set it: a resting finger that fires a key
  // set to 0.3 mm does not send it deeper (that is the owner's choice), and
  // neither does the misclick key
  lpp_init(&s, 20, 0);
  for (int i = 0; i < 4; i++)
    lpp_press(&s, 160, 12, 40);
  for (int i = 0; i < 5; i++) {
    lpp_move(&s, 24, 300);
    lpp_move(&s, 24, 600);
    lpp_move(&s, 0, 300);
    lpp_move(&s, 0, 30);
  }
  lp_mark_misclick(&s.k, &s.l);
  CHECK(s.k.misclicks >= 2 && lp_plain(&s.user, &s.l, &s.k, 20, &eff) == 20 && s.l.firm == LP_FIRM_DEFAULT,
        "4.0 plain: misclicks do not take it deeper than its own point (%d, learned %d, misclicks %d)",
        lp_plain(&s.user, &s.l, &s.k, 20, &eff), s.l.firm, s.k.misclicks);
  // ...and they make it careful: the next step lower takes longer
  for (int i = 0; i < LP_LOWER_AFTER + 4; i++)
    lpp_press(&s, 160, 12, 40);
  CHECK(lp_plain(&s.user, &s.l, &s.k, 20, &eff) == 20,
        "4.0 plain: after them it waits longer for its next step lower (%d)",
        lp_plain(&s.user, &s.l, &s.k, 20, &eff));
  // A locked profile: the counts go on, nothing it learned moves, and no
  // trial is noted that a misclick after the lock would take back
  lpp_init(&s, 128, 0);
  lp_lock(&s.k, true);
  for (int i = 0; i < LP_LOWER_AFTER + 8; i++)
    lpp_press(&s, 160, 12, 40);
  lpp_move(&s, 20, 300);
  lpp_move(&s, 0, 300);
  lpp_move(&s, 0, 30);
  CHECK(s.l.firm == LP_FIRM_DEFAULT && s.k.presses == LP_LOWER_AFTER + 8 && !s.k.run[LP_K_FIRM] &&
            !s.k.probe[LP_K_FIRM] && !s.k.more.ev[LP_K_FIRM] && !s.k.more.depth && !s.k.changed,
        "4.0 plain: locked, it counts and learns nothing (%d, run %d, trial %d, seen %d)", s.l.firm,
        s.k.run[LP_K_FIRM], s.k.probe[LP_K_FIRM], s.k.more.ev[LP_K_FIRM]);
  lp_lock(&s.k, false);
  lpp_move(&s, 42, 300);
  lpp_move(&s, 0, 300);
  lpp_move(&s, 0, 30);
  CHECK(s.k.misclicks == 1 && s.l.firm == LP_FIRM_DEFAULT && !(s.k.more.back & 0x3F),
        "4.0 plain: one misclick after the lock takes no step back (%d, careful %d)", s.l.firm,
        s.k.more.back);
  for (int i = 0; i < LP_LOWER_AFTER; i++)
    lpp_press(&s, 160, 12, 40);
  CHECK(s.l.firm <= LP_FIRM_DEFAULT, "4.0 plain: and it learns again (%d)", s.l.firm);
  // Clean presses take the point lower, a step per run, to its least; the
  // speed step is not this key's
  lpp_init(&s, 128, 0);
  for (int i = 0; i < LP_LOWER_AFTER; i++)
    lpp_press(&s, 160, 12, 40);
  CHECK(s.l.firm == LP_FIRM_DEFAULT - LP_FIRM_STEP && s.l.speed == LP_SPEED_DEFAULT &&
            s.k.changed == LP_CHG_FIRM_SHALLOWER,
        "4.0 plain: a step lower after %d clean presses (%d, step %d)", LP_LOWER_AFTER, s.l.firm,
        s.l.speed);
  for (int i = 0; i < 600; i++)
    lpp_press(&s, 160, 12, 40);
  CHECK(s.l.firm == LP_FIRM_MIN && s.l.speed == LP_SPEED_DEFAULT && s.k.misclicks == 0 &&
            lp_plain(&s.user, &s.l, &s.k, 128, &eff) == LP_FIRM_MIN,
        "4.0 plain: clean play reaches the least point (%d)", s.l.firm);
  // A resting finger sinks to 0.38 mm: it fires the low point once, and the
  // point goes past it
  int fired = 0;
  for (int i = 0; i < 5; i++) {
    const int before = s.fires;
    lpp_move(&s, 24, 300);
    lpp_move(&s, 24, 600);
    lpp_move(&s, 0, 300);
    lpp_move(&s, 0, 30);
    fired += s.fires - before;
  }
  CHECK(fired == 1 && s.k.misclicks == 1 && s.l.firm == 24 + LP_SINK_GAP,
        "4.0 plain: a resting finger fired it %d time, then the point was past it (%d)", fired,
        s.l.firm);
  // Sinks it only sees hold the point before any fires
  lpp_init(&s, 128, 0);
  for (int i = 0; i < 4; i++)
    lpp_press(&s, 160, 12, 40);
  s.l.firm = LP_FIRM_MIN;
  lpp_move(&s, 10, 300);
  lpp_move(&s, 0, 300);
  lpp_move(&s, 0, 30);
  const int f = s.fires;
  lpp_move(&s, 16, 300);
  lpp_move(&s, 0, 300);
  lpp_move(&s, 0, 30);
  CHECK(s.fires == f && lp_plain(&s.user, &s.l, &s.k, 128, &eff) == 16 + LP_SINK_GAP,
        "4.0 plain: a sink it has seen does not fire it (%d)", lp_plain(&s.user, &s.l, &s.k, 128, &eff));
  // A quick light tap that stops under the point (0.5 mm for 20 ms, fast):
  // dropped once, then the point is just over where it stopped
  lpp_init(&s, 128, 0);
  for (int i = 0; i < 4; i++)
    lpp_press(&s, 160, 12, 40);
  const int f2 = s.fires;
  lpp_move(&s, 32, 3);
  lpp_move(&s, 32, 20);
  lpp_move(&s, 0, 3);
  lpp_move(&s, 0, 30);
  CHECK(s.fires == f2 && s.k.missed == 1 && s.l.firm == 32 - LP_FIRM_STEP && s.k.outcome == LP_OUT_DROPPED,
        "4.0 plain: a tap that stopped short brings the point up to it (%d, missed %d)", s.l.firm,
        s.k.missed);
  lpp_move(&s, 32, 3);
  lpp_move(&s, 32, 20);
  lpp_move(&s, 0, 3);
  lpp_move(&s, 0, 30);
  CHECK(s.fires == f2 + 1, "4.0 plain: the next one fires (%d)", s.fires - f2);
  // The misclick and missed-it keys move the point, not the speed step
  lpp_init(&s, 128, 0);
  for (int i = 0; i < 4; i++)
    lpp_press(&s, 160, 12, 40);
  CHECK(lp_mark_misclick(&s.k, &s.l) && s.l.firm == LP_FIRM_DEFAULT + LP_FIRM_STEP &&
            s.l.speed == LP_SPEED_DEFAULT,
        "4.0 plain: the misclick key takes the point deeper (%d)", s.l.firm);
  CHECK(lp_mark_missed(&s.k, &s.l) && s.l.firm == LP_FIRM_DEFAULT && s.l.speed == LP_SPEED_DEFAULT,
        "4.0 plain: the missed-it key takes it back up (%d)", s.l.firm);
  // Rapid Trigger on such a key is learned as in Lowest point mode
  lpp_init(&s, 128, 11);
  for (int i = 0; i < LP_LOWER_AFTER; i++)
    lpp_press(&s, 160, 12, 40);
  CHECK(s.k.more.rt == -1 && lp_rt(&s.k, 11) == 10, "4.0 plain: Rapid Trigger a unit finer (%d)",
        s.k.more.rt);
  for (int i = 0; i < 400; i++)
    lpp_press(&s, 160, 12, 40);
  CHECK(lp_rt(&s.k, 11) == LP_RT_MIN, "4.0 plain: to its finest on a steady key (%d)", lp_rt(&s.k, 11));
  int extra = 0;
  for (int i = 0; i < 6; i++) {
    const int before = s.fires;
    lpp_move(&s, 200, 12);
    lpp_move(&s, 192, 3);
    lpp_move(&s, 200, 3);
    lpp_move(&s, 200, 40);
    lpp_move(&s, 0, 12);
    lpp_move(&s, 0, 20);
    extra += s.fires - before - 1;
  }
  CHECK(extra == 1 && lp_rt(&s.k, 11) >= 8 + 2,
        "4.0 plain: a bounce of 8 let it go %d time, then Rapid Trigger was wider (%d)", extra,
        lp_rt(&s.k, 11));
  // A key that also plays in Lowest point mode keeps one set of values:
  // lp_feed after lp_feed_plain judges by speed again
  CHECK(s.k.once & LP_ONCE_PLAIN, "4.0 plain: marked plain");
  intent_state_t st = {0};
  lp_feed(&s.k, &s.l, 0, 0, &st, s.t + DT);
  CHECK(!(s.k.once & LP_ONCE_PLAIN), "4.0 plain: and not once Lowest point mode plays it");
}

// 3.4: a slow, shallow hold under where the firm point starts cannot be told
// from a resting finger, so there it counts against the firm point
static void test_34_low_firm_sinks(void) {
  lps_t s;
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  s.l.firm = LP_FIRM_MIN;
  // A finger comes to rest on the key and sinks to 0.38 mm, for 2 s
  int fired = 0;
  for (int i = 0; i < 6; i++) {
    const int before = s.fires;
    lps_move(&s, 24, 300);
    lps_move(&s, 24, 2000);
    lps_move(&s, 0, 300);
    lps_move(&s, 0, 30);
    fired += s.fires - before;
  }
  CHECK(fired == 1 && s.l.firm == 24 + LP_SINK_GAP,
        "3.4: a resting finger fired the low firm point %d time, then it was past it (%d)",
        fired, s.l.firm);
  CHECK(s.k.misclicks == 1, "3.4: counted as a misclick (%d)", s.k.misclicks);
  // At its start (0.6 mm) or deeper a slow hold is meant, as before
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  for (int i = 0; i < 6; i++) {
    lps_move(&s, 44, 300);
    lps_move(&s, 44, 2000);
    lps_move(&s, 0, 300);
    lps_move(&s, 0, 30);
  }
  CHECK(s.k.misclicks == 0 && s.l.firm == LP_FIRM_DEFAULT,
        "3.4: a slow hold at the start point is meant (%d, %d)", s.k.misclicks, s.l.firm);
}

static void test_lowest_catches_brushes(void) {
  lps_t s;
  lps_init(&s, 128);
  // Learn the usual depth first
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  const uint16_t clean = s.k.presses;
  // A finger brushing the key: eased down to 0.3 mm in 5 ms (7.5 units/ms
  // at its fastest) and back. Fires at first, then the key learns: two
  // misclicks per step
  int fired_brushes = 0, last = 0;
  for (int i = 0; i < 16; i++) {
    const int before = s.fires;
    lps_ease(&s, 20, 5);
    lps_ease(&s, 0, 5);
    lps_move(&s, 0, 30);
    last = s.fires - before;
    fired_brushes += last;
  }
  CHECK(fired_brushes >= 2 && fired_brushes <= 8, "lp brushes that fired: %d",
        fired_brushes);
  CHECK(last == 0, "lp: brushes stop firing once learned");
  CHECK(s.k.misclicks == fired_brushes && s.k.presses == clean + fired_brushes,
        "lp misclicks counted (%d of %d)", s.k.misclicks, s.k.presses);
  CHECK(s.l.speed > LP_SPEED_DEFAULT && s.l.speed <= LP_SPEED_MAX,
        "lp speed limit raised (%d)", s.l.speed);
  // A real press is still fast enough and still fires low
  s.fired_at = -1;
  lps_tap(&s, 160, 12, 40, 12);
  CHECK(s.fired_at >= SOUL_ULTRA_POINT && s.fired_at <= 24,
        "lp real press still fires low (%d)", s.fired_at);
  // One brush alone (no second within the window) changes nothing
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  lps_ease(&s, 20, 5);
  lps_ease(&s, 0, 5);
  lps_move(&s, 0, 30);
  CHECK(s.k.misclicks == 1 && s.l.speed == LP_SPEED_DEFAULT,
        "lp: one misclick alone does not tighten (%d, %d)", s.k.misclicks, s.l.speed);
  for (int i = 0; i < LP_WINDOW; i++)
    lps_tap(&s, 160, 14, 40, 14);
  lps_ease(&s, 20, 5);
  lps_ease(&s, 0, 5);
  lps_move(&s, 0, 30);
  CHECK(s.k.misclicks == 2 && s.l.speed == LP_SPEED_DEFAULT,
        "lp: two misclicks far apart do not tighten (%d, %d)", s.k.misclicks, s.l.speed);
}

static void test_lowest_fast_shallow_tap_is_kept(void) {
  lps_t s;
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  // A deliberate quick tap: shallow but far over the speed limit
  for (int i = 0; i < 10; i++)
    lps_press(&s, 40, 2, 20);
  CHECK(s.k.misclicks == 0 && s.l.speed == LP_SPEED_DEFAULT,
        "lp fast shallow taps are not misclicks (%d)", s.k.misclicks);
}

// A long session of quick, shallow A/D taps (about 1 mm, eased) between deep
// habitual presses: every tap must keep firing
static void test_lowest_ad_taps_kept(void) {
  static const struct {
    int depth;
    double down, hold, up;
  } taps[] = {{73, 12, 40, 10}, {68, 15, 60, 12}, {80, 10, 30, 9},
              {58, 15, 30, 15}, {73, 18, 80, 14}, {64, 8, 25, 8}};
  lps_t s;
  lps_init(&s, 116); // the board's default 1.7 mm actuation
  s.rt_down = s.rt_up = 11;
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 200, 20, 60, 20);
  int missed = 0;
  for (int i = 0; i < 600; i++) {
    if (i % 10 == 9) {
      lps_tap(&s, 200, 20, 60, 20);
      continue;
    }
    const int t = i % 6;
    const int before = s.fires;
    lps_tap(&s, taps[t].depth, taps[t].down, taps[t].hold, taps[t].up);
    if (s.fires == before)
      missed++;
  }
  CHECK(missed == 0, "lp: quick 1 mm taps dropped: %d of 540", missed);
  CHECK(s.l.speed <= LP_SPEED_DEFAULT + 1 && s.l.firm <= LP_FIRM_DEFAULT + LP_FIRM_STEP,
        "lp: taps did not tighten the key (%d/%d, misclicks %d)", s.l.speed,
        s.l.firm, s.k.misclicks);
}

static void test_lowest_slow_sinks(void) {
  lps_t s;
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  // A resting finger sinking slowly past the firm point and back up
  int fired = 0;
  for (int i = 0; i < 12; i++) {
    const int before = s.fires;
    lps_move(&s, 44, 300);
    lps_move(&s, 0, 300);
    fired += s.fires - before;
  }
  CHECK(fired >= 2 && fired <= 8, "lp slow sinks that fired: %d", fired);
  CHECK(s.l.firm > 44 && s.l.firm <= LP_FIRM_MAX, "lp firm point moved past the sink (%d)", s.l.firm);
  // A slow deliberate press still fires at the firm point
  s.fired_at = -1;
  lps_press(&s, 160, 200, 40);
  CHECK(s.fired_at == s.l.firm || s.fired_at == s.l.firm + 1,
        "lp slow press fires at the firm point (%d / %d)", s.fired_at, s.l.firm);
  // Shallow holds (W held at 0.7 mm to walk) are meant: never misclicks
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  for (int i = 0; i < 10; i++) {
    lps_move(&s, 48, 200);
    lps_move(&s, 48, 400);
    lps_move(&s, 0, 200);
  }
  CHECK(s.k.misclicks == 0 && s.l.firm <= LP_FIRM_DEFAULT,
        "lp: shallow holds are not misclicks (%d, firm %d)", s.k.misclicks, s.l.firm);
  // 2.10: a low actuation point (0.63 mm, as Auto optimise can write) no
  // longer stops the firm point: the sinks stop firing (2.09 stayed at 40
  // and fired on every sink)
  lps_init(&s, 40);
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  int late = 0;
  for (int i = 0; i < 20; i++) {
    const int before = s.fires;
    lps_move(&s, 44, 300);
    lps_move(&s, 0, 300);
    if (i >= 15)
      late += s.fires - before;
  }
  CHECK(s.l.firm > 44 && late == 0,
        "2.10 lp: firm point tightens past a low actuation (%d, late sinks fired %d)",
        s.l.firm, late);
}

// Lots of misclicks: the learned values stay inside their bounds, and drift
// back towards the defaults once play is clean
static void test_lowest_bounds_and_recovery(void) {
  lps_t s;
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  for (int i = 0; i < 200; i++) {
    lps_ease(&s, 25, 5); // brushes
    lps_ease(&s, 0, 5);
    lps_move(&s, 0, 20);
    lps_move(&s, 44, 300); // and slow sinks
    lps_move(&s, 0, 300);
  }
  CHECK(s.l.speed <= LP_FIRM_ONLY && s.l.firm <= LP_FIRM_MAX,
        "lp: bounded (%d/%d)", s.l.speed, s.l.firm);
  CHECK(s.l.firm > LP_FIRM_DEFAULT, "lp: firm point raised (%d)", s.l.firm);
  // Clean play brings it down again: over its start a step every LP_QUIET
  // clean presses, however careful it has become under its start
  CHECK((s.k.more.back & 3) == LP_BACK_MAX && ((s.k.more.back >> 2) & 3) >= 1,
        "lp: as careful as it gets after a storm (%02x)", s.k.more.back);
  const uint8_t tight = s.l.speed, deep = s.l.firm;
  int n = 0, first_step = -1;
  while ((s.l.speed > LP_SPEED_DEFAULT || s.l.firm > LP_FIRM_DEFAULT) && n < 20000) {
    lps_tap(&s, 160, 14, 40, 14);
    n++;
    CHECK(s.l.speed <= tight && s.l.firm <= deep, "lp: clean play never tightens");
    if (first_step < 0 && s.l.speed < tight)
      first_step = n;
  }
  CHECK(tight > LP_SPEED_DEFAULT && first_step > (int)LP_QUIET - 8 && first_step <= (int)LP_QUIET,
        "lp: tightened to %d, first step lower after %d clean presses", tight, first_step);
  CHECK(n < 20000 && s.k.misclicks > 0, "lp: back to its start after %d clean presses", n);
  // Values saved by older firmware are brought into the bounds (and the
  // change is reported so they get saved)
  lp_key_t k;
  lp_learned_t l;
  lp_reset_key(&k, &l);
  l.speed = 40;
  l.firm = 89;
  l.rest = 50;
  intent_state_t st;
  memset(&st, 0, sizeof(st));
  CHECK(lp_feed(&k, &l, 0, 0, &st, 1000), "lp: old values reported changed");
  CHECK(l.speed == LP_SPEED_MAX && l.firm == LP_FIRM_MAX && l.rest == LP_REST_MAX,
        "lp: old values clamped (%d/%d/%d)", l.speed, l.firm, l.rest);
  CHECK(!lp_feed(&k, &l, 0, 0, &st, 2000), "lp: then unchanged");
}

// A finger resting on a key (or drift) without firing: the stroke ends and
// is learned as rest, instead of staying open for ever
static void test_lowest_resting_finger(void) {
  lp_key_t k;
  lp_learned_t l;
  intent_state_t st;
  lp_reset_key(&k, &l);
  memset(&st, 0, sizeof(st));
  uint32_t t = 1000;
  bool ended = false, changed = false;
  for (int i = 0; i < 4 * 4000; i++) { // 4 s at 4 kHz
    t += 250;
    changed |= lp_feed(&k, &l, 4, 0, &st, t);
    if (!k.in_stroke)
      ended = true;
  }
  CHECK(ended && changed && l.rest == 4, "lp: resting at 4 learned as rest (%d)", l.rest);
  CHECK(!k.in_stroke, "lp: no stroke left open");
  // Resting deep: rest stops at LP_REST_MAX
  lp_reset_key(&k, &l);
  for (int i = 0; i < 20 * 4000; i++) {
    t += 250;
    lp_feed(&k, &l, 30, 0, &st, t);
  }
  CHECK(l.rest == LP_REST_MAX, "lp: rest learned at most %d (%d)", LP_REST_MAX, l.rest);
}

static void test_lowest_rest_wobble(void) {
  lps_t s;
  lps_init(&s, 128);
  // Slow wobble at rest up to 9 units: never fires, sets the top dead zone
  for (int i = 0; i < 20; i++) {
    lps_move(&s, 9, 40);
    lps_move(&s, 0, 40);
  }
  CHECK(s.fires == 0, "lp wobble never fires");
  // (a wobble of one unit over the rest never starts a stroke, and stays
  // under the point anyway)
  CHECK(s.l.rest >= 8 && s.l.rest <= 9 && lp_point(&s.l) > 9,
        "lp rest learned %d point %d",
        s.l.rest, lp_point(&s.l));
  // One slow sink to 18 and back raises it a step only
  const uint8_t r0 = s.l.rest;
  lps_move(&s, 18, 200);
  lps_move(&s, 0, 200);
  CHECK(s.l.rest == r0 + LP_REST_STEP, "lp rest steps up slowly (%d)", s.l.rest);
  // Deep slow sinks are not wobble
  lp_reset_key(&s.k, &s.l);
  lps_move(&s, 30, 300);
  lps_move(&s, 0, 300);
  CHECK(s.l.rest == 0, "lp: a sink past 0.3 mm is not rest wobble (%d)", s.l.rest);
}

static void test_lowest_rapid_trigger(void) {
  lps_t s;
  lps_init(&s, 128);
  s.rt_down = s.rt_up = 11;
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  // Pressed, then lifted and pushed again without going back to the top:
  // Rapid Trigger re-presses are not judged
  const uint16_t p = s.k.presses;
  lps_move(&s, 160, 12);
  for (int i = 0; i < 5; i++) {
    lps_move(&s, 120, 5);
    lps_move(&s, 160, 5);
  }
  lps_move(&s, 0, 12);
  lps_move(&s, 0, 20);
  CHECK(s.fires >= 8 + 6, "lp + Rapid Trigger re-presses (%d)", s.fires);
  CHECK(s.k.presses == p + 1 && s.k.misclicks == 0,
        "lp: one stroke judged once (%d)", s.k.presses - p);
}

static void test_lowest_noise(void) {
  // Sensor noise of 0-5 units at rest for 10 s at 2 kHz: never fires at the
  // lowest point, and is learned as rest movement
  lps_t s;
  lps_init(&s, 128);
  srand(11);
  for (int i = 0; i < 20000; i++) {
    soul_key_t eff;
    uint8_t firm;
    lp_effective(&s.user, &s.l, s.ap, &eff, &firm);
    s.t += DT;
    const uint8_t d = (uint8_t)(rand() % 6);
    intent_step_rt(&s.st, &eff, firm, 0, 0, true, soul_dead_zone(&eff, d), d,
                   s.t, false);
    lp_feed(&s.k, &s.l, d, 0, &s.st, s.t);
    if (s.st.pressed) {
      CHECK(false, "lp noise fired at sample %d", i);
      break;
    }
  }
  CHECK(s.l.rest >= 3 && s.l.rest <= 5, "lp noise learned as rest (%d)", s.l.rest);
}

static void test_key_print_unfired(void) {
  kp_init(&kp);
  kp_start(&kp, 1000);
  uint32_t t = 2000;
  // 10 real presses (fire at 73), 4 brushes to 30 and 2 taps that stop at 60
  for (int i = 0; i < 10; i++)
    kp_stroke(&kp, 9, &t, 200, 15, 50, 15, 73);
  for (int i = 0; i < 4; i++)
    kp_stroke(&kp, 9, &t, 30, 10, 10, 10, 73);
  for (int i = 0; i < 2; i++)
    kp_stroke(&kp, 9, &t, 60, 10, 10, 10, 73);
  kp_unfired_t u;
  kp_unfired(&kp, 9, &u);
  CHECK(u.count == 6 && u.deepest == 60 && u.average == 40,
        "unfired strokes %d deepest %d average %d", u.count, u.deepest, u.average);
  kp_summary_t sm;
  kp_summary(&kp, 9, &sm);
  CHECK(sm.strokes == 16, "all strokes still counted (%d)", sm.strokes);
}

// The bump guard against the 32-bit microsecond clock (wraps every 71.6 min)
static void test_bump_clock_wrap(void) {
  soul_bump_t b;
  memset(&b, 0, sizeof(b));
  // Never tripped, 35.8 min after boot (first scan then)
  soul_bump_begin(&b, 0x80000000u + 1000u);
  CHECK(!b.active, "bump: never tripped reads inactive at 2^31 us");
  // Scanned all along: never active without a trip
  memset(&b, 0, sizeof(b));
  bool any = false;
  for (uint64_t t = 0; t < 0x180000000ull; t += 997u * 1000u) {
    soul_bump_begin(&b, (uint32_t)t);
    any |= b.active;
    soul_bump_end(&b, (uint32_t)t);
  }
  CHECK(!any, "bump: never active over 1.5 clock wraps without a trip");
  // Tripped once at 1 s, then scanned: over after 40 ms, and still over 36
  // min (and 71.6 min) later
  memset(&b, 0, sizeof(b));
  soul_bump_begin(&b, 1000000u);
  b.count = SOUL_BUMP_KEYS;
  soul_bump_end(&b, 1000000u);
  soul_bump_begin(&b, 1000000u + SOUL_BUMP_US / 2);
  CHECK(b.active, "bump: active inside the window");
  soul_bump_end(&b, 1000000u + SOUL_BUMP_US / 2);
  soul_bump_begin(&b, 1000000u + SOUL_BUMP_US + 1);
  CHECK(!b.active, "bump: over after the window");
  soul_bump_end(&b, 1000000u + SOUL_BUMP_US + 1);
  soul_bump_begin(&b, 1000000u + 0x80000000u + 1000u);
  CHECK(!b.active, "bump: inactive 36 min after a trip");
  // Tripped, then no scan for 36 min (a long pause): still not active
  memset(&b, 0, sizeof(b));
  soul_bump_begin(&b, 1000000u);
  b.count = SOUL_BUMP_KEYS;
  soul_bump_end(&b, 1000000u);
  soul_bump_begin(&b, 1000000u + 0x80000000u + 1000u);
  CHECK(!b.active, "bump: inactive 36 min after a trip with no scan between");
  CHECK(b.trips == 1, "bump trips %u", b.trips);
}

// fw/src/matrix.c with Dynamic Keystroke on the key: DKS turns Rapid Trigger
// off while the key is down, which must not turn Intent Trigger off (it did,
// and the key chattered: 14 presses on one fast press)
static void test_dks_keeps_intent(void) {
  soul_key_t k = SOUL_KEY_DEFAULT;
  k.flags = SOUL_KEY_ULTRA;
  intent_state_t st;
  memset(&st, 0, sizeof(st));
  bool rt_disabled = false, pressed = false;
  const uint8_t ap = 73, rt = 11;
  uint32_t t = 1000;
  int presses = 0;
  // A fast press to 60 (never reaching the 1.0 mm actuation) and back
  for (int i = 0; i < 80; i++) {
    const uint8_t d = (uint8_t)(i < 30 ? i * 2 : i < 60 ? (60 - i) * 2 : 0);
    t += 250;
    // As in matrix.c: Intent stays on, only Rapid Trigger goes
    const bool now = intent_step_rt(&st, &k, ap, rt_disabled ? 0 : rt, rt,
                                    false, d, d, t, false);
    if (now != pressed) {
      if (now)
        presses++;
      rt_disabled = now; // DKS: pressed -> Rapid Trigger off, released -> on
    }
    pressed = now;
  }
  CHECK(presses == 1 && !pressed, "Ultra + DKS: one press on one tap (%d)", presses);
}

// A top dead zone makes the travel jump from 0 to past the zone: that jump
// must not count as speed (it fired Ultra Click on a slow sink)
static void test_dead_zone_no_speed_spike(void) {
  static const struct {
    uint8_t top, flags, point;
    double speed;
    int noise;
  } cases[] = {{5, SOUL_KEY_ULTRA, 8, 0.5, 0},  {5, SOUL_KEY_ULTRA, 8, 0.2, 0},
               {10, SOUL_KEY_INTENT, 12, 0.5, 0}, {10, SOUL_KEY_INTENT, 15, 0.5, 0},
               {5, SOUL_KEY_ULTRA, 8, 0.5, 1},  {10, SOUL_KEY_INTENT, 12, 0.5, 1}};
  for (unsigned c = 0; c < sizeof(cases) / sizeof(cases[0]); c++)
    for (uint32_t dt = 250; dt <= 500; dt += 250) {
      soul_key_t k = SOUL_KEY_DEFAULT;
      k.flags = cases[c].flags;
      k.top_dz = cases[c].top;
      k.it_point = cases[c].point;
      intent_state_t st;
      memset(&st, 0, sizeof(st));
      uint32_t t = 1000;
      int fired = -1;
      bool by_intent = false;
      const int n = (int)(95 * 1000.0 / (cases[c].speed * dt));
      for (int i = 0; i < n; i++) {
        t += dt;
        int raw = (int)(cases[c].speed * i * dt / 1000.0) + (cases[c].noise && (i & 1));
        if (raw > 90)
          raw = 90;
        const uint8_t d = soul_dead_zone(&k, (uint8_t)raw);
        if (intent_step_rt(&st, &k, 73, 0, 0, true, d, (uint8_t)raw, t, false) &&
            fired < 0) {
          fired = raw;
          by_intent = st.by_intent;
        }
      }
      CHECK(fired >= 73 && !by_intent,
            "dead zone %u: slow sink fired at %d by intent %d (dt %u)",
            cases[c].top, fired, by_intent, dt);
    }
  // Lowest point mode with a learned rest (its top dead zone) and noise
  for (uint8_t rest = 0; rest <= 12; rest += 6) {
    soul_key_t user = SOUL_KEY_DEFAULT, k;
    lp_learned_t l = LP_LEARNED_DEFAULT;
    l.rest = rest;
    uint8_t firm;
    lp_effective(&user, &l, 73, &k, &firm);
    intent_state_t st;
    memset(&st, 0, sizeof(st));
    uint32_t t = 1000;
    int fired = -1;
    for (int i = 0; i < 1600; i++) {
      t += 250;
      int raw = (int)(0.2 * i * 250 / 1000.0) + (i & 1);
      const uint8_t d = soul_dead_zone(&k, (uint8_t)raw);
      if (intent_step_rt(&st, &k, firm, 0, 0, true, d, (uint8_t)raw, t, false) &&
          fired < 0)
        fired = raw;
    }
    CHECK(fired >= firm && !st.by_intent, "lp rest %u: slow sink fired at %d (firm %u)",
          rest, fired, firm);
  }
  // A fast press past the zone still fires right after it
  soul_key_t k = SOUL_KEY_DEFAULT;
  k.flags = SOUL_KEY_ULTRA;
  k.top_dz = 5;
  intent_state_t st;
  memset(&st, 0, sizeof(st));
  int fired = -1;
  for (int i = 1; i <= 40; i++) {
    const uint8_t raw = (uint8_t)(i * 4);
    if (intent_step_rt(&st, &k, 73, 0, 0, true, soul_dead_zone(&k, raw), raw,
                       1000u + (uint32_t)i * 250u, false) && fired < 0)
      fired = raw;
  }
  CHECK(fired >= 6 && fired <= 16 && st.by_intent, "dead zone: fast press fired at %d", fired);
}

// After a let-go, a key resting a little lower than before (drift) is back at
// rest once it sits still: a slow sink then needs the firm point again
static void test_intent_rearms_when_still(void) {
  sim_t s;
  sim_init(&s, 73);
  s.k.it_point = 8; // floor 4
  sim_move(&s, 150, 10);
  CHECK(s.st.pressed, "re-arm: pressed");
  sim_move(&s, 5, 5); // quick lift, back to 5 (over the floor of 4)
  CHECK(!s.st.pressed && s.st.phase == INTENT_LIFTED, "re-arm: lifted (%d)", s.st.phase);
  sim_move(&s, 5, 150); // rests there
  CHECK(s.st.phase == INTENT_IDLE, "re-arm: still under the point = idle (%d)", s.st.phase);
  s.fired_at = -1;
  sim_move(&s, 44, 400); // then a slow sink
  CHECK(s.fired_at < 0, "re-arm: slow sink after drift did not fire (%d)", s.fired_at);
  // Not still (moving about under the point): stays lifted, a quick push
  // back down presses again
  sim_init(&s, 73);
  s.k.it_point = 8;
  sim_move(&s, 150, 10);
  sim_move(&s, 5, 5);
  for (int i = 0; i < 4; i++) {
    sim_move(&s, 7, 3);
    sim_move(&s, 5, 3);
  }
  CHECK(s.st.phase == INTENT_LIFTED, "re-arm: moving keeps it lifted (%d)", s.st.phase);
  s.fired_at = -1;
  sim_move(&s, 30, 3);
  CHECK(s.fired_at >= 0 && s.fired_at <= 16, "re-arm: push back down pressed again (%d)", s.fired_at);
}

// Intent Trigger with Rapid Trigger: libhmk's strict rule (more than the
// distance) and its Continuous setting
static void test_intent_rt_like_libhmk(void) {
  sim_t s;
  sim_init(&s, 73);
  s.rt_down = s.rt_up = 10;
  sim_move(&s, 100, 8);
  CHECK(s.st.pressed, "strict: pressed");
  // (quick moves: a press under SOUL_HOLD_US, so no hold guard)
  sim_move(&s, 90, 40); // rose exactly rt_up
  CHECK(s.st.pressed, "strict: a rise of exactly rt_up holds");
  sim_move(&s, 89, 10);
  CHECK(!s.st.pressed, "strict: a rise of more lets go");
  sim_move(&s, 99, 400); // pushed exactly rt_down
  CHECK(!s.st.pressed, "strict: a push of exactly rt_down stays up");
  sim_move(&s, 100, 50);
  CHECK(s.st.pressed, "strict: more presses again");
  // Not continuous: once the key rises back over where it fired, Rapid
  // Trigger is over (released, idle) and a slow sink needs the firm point
  sim_init(&s, 73);
  s.rt_down = s.rt_up = 10;
  s.cont = false;
  sim_move(&s, 150, 10);
  const int at = s.fired_at;
  CHECK(at >= 0 && at < 30, "not continuous: fast press fired at %d", at);
  sim_move(&s, 4, 800); // slow rise to near the top: Rapid Trigger lets go
  CHECK(!s.st.pressed && s.st.phase == INTENT_IDLE, "not continuous: idle over the fire point (%d)",
        s.st.phase);
  s.fired_at = -1;
  sim_move(&s, 60, 600);
  CHECK(s.fired_at < 0, "not continuous: slow sink waits for the firm point (%d)", s.fired_at);
  // A press at the firm point resets at the firm point
  sim_init(&s, 73);
  s.rt_down = s.rt_up = 10;
  s.cont = false;
  sim_move(&s, 120, 600);
  CHECK(s.st.pressed && !s.st.by_intent, "not continuous: slow press at the firm point");
  sim_move(&s, 80, 600);
  sim_move(&s, 100, 600); // Rapid Trigger works deeper than the firm point
  CHECK(s.st.pressed, "not continuous: re-pressed under the firm point");
  // (one unit under it, and a flicker back onto the point is no press: r8)
  sim_move(&s, 72, 600);
  CHECK(!s.st.pressed && s.st.phase == INTENT_LIFTED, "not continuous: not reset yet right at the firm point");
  sim_move(&s, 73, 600);
  CHECK(!s.st.pressed, "not continuous: a flicker on the firm point on the way up is no press");
  sim_move(&s, 71, 600);
  CHECK(!s.st.pressed && s.st.phase == INTENT_IDLE, "not continuous: reset under the firm point");
  sim_move(&s, 60, 600);
  sim_move(&s, 72, 600);
  CHECK(!s.st.pressed, "not continuous: no Rapid Trigger above the firm point");
  // Continuous: Rapid Trigger keeps going up to the top
  sim_init(&s, 73);
  s.rt_down = s.rt_up = 10;
  sim_move(&s, 120, 600);
  sim_move(&s, 50, 600);
  sim_move(&s, 64, 600);
  CHECK(s.st.pressed, "continuous: Rapid Trigger above the firm point");
}

static void test_lowest_user_top_dead_zone(void) {
  soul_key_t u = SOUL_KEY_DEFAULT, e;
  lp_learned_t l = LP_LEARNED_DEFAULT;
  uint8_t firm;
  u.top_dz = 10;
  l.rest = 4;
  lp_effective(&u, &l, 128, &e, &firm);
  CHECK(e.top_dz == 10 && e.it_point == 11 && firm >= 13,
        "lp keeps the user's larger top dead zone (%u, point %u, firm %u)", e.top_dz,
        e.it_point, firm);
  u.top_dz = 2;
  lp_effective(&u, &l, 128, &e, &firm);
  CHECK(e.top_dz == 4 && e.it_point == 6, "lp: learned rest when larger (%u, %u)",
        e.top_dz, e.it_point);
}

// Key Print: Ultra Click fires under the stroke gate (wobble + 6). Those
// presses are strokes too, and their flags do not leak into the next one
static void test_key_print_shallow_fires(void) {
  static key_print_t k3;
  kp_init(&k3);
  kp_start(&k3, 0);
  soul_key_t k = SOUL_KEY_DEFAULT;
  k.flags = SOUL_KEY_ULTRA | SOUL_KEY_PRINT;
  intent_state_t st;
  memset(&st, 0, sizeof(st));
  uint32_t t = 1000;
  // Rest wobble of 11 (a slow 0-11-0 drift): the stroke gate is at 17
  for (int r = 0; r < 5; r++)
    for (int i = 0; i <= 22; i++) {
      t += 20000;
      kp_feed(&k3, 0, (uint8_t)(i <= 11 ? i : 22 - i), t);
    }
  CHECK(k3.keys[0].rest_wobble == 11, "kp wobble %u", k3.keys[0].rest_wobble);
  int fires = 0;
  // (2.08: the speed is taken over 1.5 ms at any scan rate, so a tap has to
  // cover about 9 units in that time to pass 6 units/ms; 2.07 took it over 4
  // samples, 0.75 ms at this 4 kHz step)
  static const int tap[] = {0, 4, 8, 12, 16, 16, 10, 4, 0};
  for (int n = 0; n < 10; n++) {
    for (int i = 0; i < 20; i++) {
      t += 500;
      kp_feed(&k3, 0, 0, t);
      const bool was = st.pressed;
      const bool p = intent_step_rt(&st, &k, 73, 0, 0, true, 0, 0, t, false);
      if (p != was)
        kp_logical(&k3, 0, p, st.by_intent, t);
    }
    for (unsigned i = 0; i < 9; i++) {
      t += 250;
      kp_feed(&k3, 0, (uint8_t)tap[i], t);
      const bool was = st.pressed;
      const bool p = intent_step_rt(&st, &k, 73, 0, 0, true, (uint8_t)tap[i],
                                    (uint8_t)tap[i], t, false);
      if (p != was) {
        kp_logical(&k3, 0, p, st.by_intent, t);
        if (p)
          fires++;
      }
    }
  }
  for (int i = 0; i < 20; i++) {
    t += 500;
    kp_feed(&k3, 0, 0, t);
  }
  kp_summary_t s;
  kp_unfired_t u;
  kp_summary(&k3, 0, &s);
  kp_unfired(&k3, 0, &u);
  // (shallow: under 0.6 mm until a usual depth is known after 4 strokes)
  CHECK(fires == 10 && s.strokes == 10 && s.intent_fires == 10 && s.shallow_fires >= 4 &&
            u.count == 0,
        "kp shallow Ultra fires: fired %d strokes %u intent %u shallow %u unfired %u", fires,
        s.strokes, s.intent_fires, s.shallow_fires, u.count);
  CHECK(!k3.keys[0].stroke_fired && !k3.keys[0].stroke_intent, "kp: no flags left over");
  // A slow brush that does not fire is an unfired stroke, not a fired one
  // (deeper than KP_REST_MOVE_MAX: a slow one up to 30 is learned as wobble
  // on the way up and is rest movement)
  for (int i = 0; i <= 100; i++) {
    t += 5000;
    kp_feed(&k3, 0, (uint8_t)(i <= 50 ? i : 100 - i), t);
  }
  kp_unfired(&k3, 0, &u);
  kp_summary(&k3, 0, &s);
  CHECK(s.strokes == 11 && u.count == 1 && s.intent_fires == 10,
        "kp: brush after them unfired (strokes %u unfired %u)", s.strokes, u.count);
}

// Key Print's rest wobble: a slow press must not ratchet it up (one slow
// press used to make it 119-150)
static void test_key_print_wobble_no_ratchet(void) {
  static key_print_t k4;
  kp_init(&k4);
  kp_start(&k4, 0);
  uint32_t t = 1000;
  for (int i = 0; i <= 600; i++) { // 0 -> 150 at 0.5 units/ms
    t += 500;
    kp_feed(&k4, 1, (uint8_t)(i / 4), t);
  }
  CHECK(k4.keys[1].rest_wobble <= 2, "kp: slow press wobble %u", k4.keys[1].rest_wobble);
  // A very slow sink (3 s to 120 and back) is capped at KP_WOBBLE_MAX
  for (int i = 0; i < 12000; i++) {
    t += 250;
    kp_feed(&k4, 2, (uint8_t)(120 * i / 12000), t);
  }
  for (int i = 12000; i >= 0; i--) {
    t += 250;
    kp_feed(&k4, 2, (uint8_t)(120 * i / 12000), t);
  }
  CHECK(k4.keys[2].rest_wobble <= KP_WOBBLE_MAX, "kp: slow sink wobble %u",
        k4.keys[2].rest_wobble);
  kp_suggestion_t g;
  kp_summary_t sm;
  kp_summary(&k4, 2, &sm);
  CHECK(sm.strokes == 1, "kp: slow sink is one stroke (%u)", sm.strokes);
  // Wobble at rest under 50 ms is not learned
  kp_init(&k4);
  kp_start(&k4, t);
  for (int i = 0; i < 120; i++) {
    t += 500;
    kp_feed(&k4, 3, (uint8_t)(i < 60 ? 0 : 4), t);
  }
  CHECK(k4.keys[3].rest_wobble == 4, "kp: wobble after resting 60 ms (%u)", k4.keys[3].rest_wobble);
  kp_init(&k4);
  kp_start(&k4, t);
  for (int i = 0; i < 120; i++) {
    t += 500;
    kp_feed(&k4, 3, (uint8_t)(i < 60 ? 30 : 4), t); // was deep, then 30 ms at 4
  }
  CHECK(k4.keys[3].rest_wobble == 0, "kp: no wobble right after being deep (%u)",
        k4.keys[3].rest_wobble);
  (void)g;
}

// Key Print on noisy sensors and on a reading that sits above 0 at rest (an
// X68 HE on the AT32 firmware: a key whose rest the matrix has not got right
// reads 50 at rest for good). Every press must be counted, from the first one
// on, and the noise of keys nobody touches must not make strokes.
static uint32_t kp_noise_seed = 12345;
static int kp_noise(int span) { // -span..span
  kp_noise_seed = kp_noise_seed * 1103515245u + 12345u;
  return (int)((kp_noise_seed >> 16) % (uint32_t)(2 * span + 1)) - span;
}

static void test_key_print_noisy_rest(void) {
  static key_print_t kn;
  kp_init(&kn);
  kp_start(&kn, 0);
  uint32_t t = 0;
  bool down = false;
  int walk = 0;   // key 1: slow drift 0-15 plus a little white noise
  int presses = 0;
  // Key 0: rests at 50 (+-4), pressed from the first millisecond on. Keys 2
  // and 3 rest at 50 and 0 with the same noise; key 1 drifts.
  for (int round = 0; round < 2; round++) {
    for (int n = 0; n < 20; n++) {
      // 15 ms down to 220, held 40 ms, 15 ms back up, 120 ms at rest
      for (int ms = 0; ms < 190; ms++) {
        t += 1000;
        int d = 50;
        if (ms < 15)
          d = 50 + (220 - 50) * ms / 15;
        else if (ms < 55)
          d = 220;
        else if (ms < 70)
          d = 220 - (220 - 50) * (ms - 55) / 15;
        d += kp_noise(4);
        kp_feed(&kn, 0, (uint8_t)d, t);
        if (!down && d >= 120) {
          down = true;
          presses++;
          kp_logical(&kn, 0, true, false, t);
        } else if (down && d < 100) {
          down = false;
          kp_logical(&kn, 0, false, false, t);
        }
        walk += kp_noise(1);
        walk = walk < 0 ? 0 : walk > 15 ? 15 : walk;
        const int w = walk + kp_noise(2);
        kp_feed(&kn, 1, (uint8_t)(w < 0 ? 0 : w), t);
        kp_feed(&kn, 2, (uint8_t)(50 + kp_noise(4)), t);
        kp_feed(&kn, 3, (uint8_t)(4 + kp_noise(4)), t);
      }
    }
    for (int ms = 0; ms < 1000; ms++) { // a second at rest between the rounds
      t += 1000;
      kp_feed(&kn, 0, (uint8_t)(50 + kp_noise(4)), t);
      kp_feed(&kn, 1, (uint8_t)(walk + 2), t);
      kp_feed(&kn, 2, (uint8_t)(50 + kp_noise(4)), t);
      kp_feed(&kn, 3, (uint8_t)(4 + kp_noise(4)), t);
    }
  }
  kp_summary_t s[4];
  kp_unfired_t u[4];
  for (uint8_t k = 0; k < 4; k++) {
    kp_summary(&kn, k, &s[k]);
    kp_unfired(&kn, k, &u[k]);
  }
  CHECK(presses == 40 && s[0].strokes == 40 && u[0].count == 0,
        "kp offset rest: %d presses, %u strokes, %u unfired", presses, s[0].strokes,
        u[0].count);
  CHECK(s[0].depth >= 210 && s[0].rest_wobble >= 46 && s[0].rest_wobble <= 70,
        "kp offset rest: depth %u rest wobble %u", s[0].depth, s[0].rest_wobble);
  CHECK(s[1].strokes == 0 && s[2].strokes == 0 && s[3].strokes == 0,
        "kp noise strokes on keys nobody touched: drift %u, rest 50 %u, rest 4 %u",
        s[1].strokes, s[2].strokes, s[3].strokes);
  printf("kp noisy rest: wobble drift %u, rest 50 %u, rest 4 %u\n", s[1].rest_wobble,
         s[2].rest_wobble, s[3].rest_wobble);
}

// The Key Print clock keeps going past the 32-bit microsecond wrap (71.6 min)
static void test_key_print_clock(void) {
  static key_print_t k5;
  kp_init(&k5);
  uint32_t t = 0xF0000000u;
  kp_start(&k5, t);
  for (int i = 0; i < 3 * 3600 * 10; i++) { // 3 hours, ticks every 100 ms
    t += 100000u;
    kp_tick(&k5, t);
  }
  CHECK(kp_elapsed_s(&k5) == 3 * 3600, "kp clock %u s", (unsigned)kp_elapsed_s(&k5));
  for (int i = 0; i < 7; i++) { // odd ticks keep the remainder
    t += 1234u;
    kp_tick(&k5, t);
  }
  CHECK(k5.elapsed_ms == 3u * 3600u * 1000u + 8u, "kp clock ms %u", (unsigned)k5.elapsed_ms);
  kp_stop(&k5);
  CHECK(kp_elapsed_s(&k5) == 0, "kp clock stopped");
}

//--------------------------------------------------------------------+
// 2.08: time-based speed and confirmation, the speed ladder, home / reach
// keys, the learner fixes, the misclick key, the neighbour shadow and the
// per-key noise statistics. Numbers in the comments come from the
// misclick simulation (misclicks.md, re-run on this core).
//--------------------------------------------------------------------+

static double t208_smooth(double x) {
  if (x <= 0)
    return 0;
  if (x >= 1)
    return 1;
  return x * x * x * (10 - 15 * x + 6 * x * x);
}

static uint32_t t208_seed = 1;
static double t208_rand(void) {
  t208_seed = t208_seed * 1103515245u + 12345u;
  return (double)((t208_seed >> 8) & 0xFFFFFF) / 16777216.0;
}

// One Intent Trigger key at a fixed limit and confirmation, scanned every dt
// us: an eased stroke to `depth` in `ms_down`, held, back up. Returns the
// travel it first fired at (-1 = never)
static int t208_stroke(uint32_t dt, uint8_t limit, uint32_t confirm, double depth,
                       double ms_down, double ms_hold, double ms_up, int noise) {
  intent_state_t st;
  memset(&st, 0, sizeof(st));
  soul_key_t k = SOUL_KEY_DEFAULT;
  k.flags = SOUL_KEY_INTENT;
  k.it_speed = limit;
  k.it_point = SOUL_ULTRA_POINT;
  k.top_dz = 3;
  uint32_t t = 1000;
  int fired = -1;
  const double total = 20 + ms_down + ms_hold + ms_up + 20;
  for (double ms = 0; ms < total; ms += dt / 1000.0) {
    double p = 0;
    const double m = ms - 20;
    if (m < 0)
      p = 0;
    else if (m < ms_down)
      p = depth * t208_smooth(m / ms_down);
    else if (m < ms_down + ms_hold)
      p = depth;
    else
      p = depth * (1 - t208_smooth((m - ms_down - ms_hold) / ms_up));
    int r = (int)(p + 0.5) + (noise ? (int)(t208_rand() * (noise + 1)) : 0);
    if (r > 255)
      r = 255;
    t += dt;
    const uint8_t raw = (uint8_t)r;
    intent_step_cfm(&st, &k, 128, 0, 0, true, soul_dead_zone(&k, raw), raw, t,
                    false, confirm);
    if (st.pressed && fired < 0)
      fired = raw;
  }
  return fired;
}

// The same strokes at 4 kHz, 2 kHz and the board's real ~1.55 kHz: the speed
// is taken over time and a fast press confirmed over time, so the scan rate
// barely changes what fires (2.07 counted readings: 53 % of brushes fired at
// 2 kHz, 65 % at 4 kHz in the simulation)
static void test_208_scan_rate(void) {
  static const uint32_t dts[] = {250, 500, 650};
  int brushes[3] = {0, 0, 0};
  double depth_sum[3] = {0, 0, 0};
  int missed[3] = {0, 0, 0};
  for (int r = 0; r < 3; r++) {
    t208_seed = 7;
    for (int i = 0; i < 200; i++) {
      const double d = 10 + t208_rand() * 20, tm = 2 + t208_rand() * 10;
      if (t208_stroke(dts[r], 6, INTENT_CONFIRM_US, d, tm, 0, tm, 0) >= 0)
        brushes[r]++;
    }
    t208_seed = 9;
    for (int i = 0; i < 100; i++) {
      const double d = 64 + t208_rand() * 190, tm = 6 + t208_rand() * 9;
      const int f = t208_stroke(dts[r], 6, INTENT_CONFIRM_US, d, tm, 40, tm, 0);
      if (f < 0)
        missed[r]++;
      else
        depth_sum[r] += f;
    }
  }
  printf("2.08 scan rate: brushes fired of 200 at 4 / 2 / 1.55 kHz: %d / %d / %d; "
         "real presses: mean fire depth %.1f / %.1f / %.1f\n",
         brushes[0], brushes[1], brushes[2], depth_sum[0] / 100, depth_sum[1] / 100,
         depth_sum[2] / 100);
  CHECK(!missed[0] && !missed[1] && !missed[2], "2.08: real presses all fire (%d %d %d)",
        missed[0], missed[1], missed[2]);
  CHECK(abs(brushes[0] - brushes[1]) <= 20 && abs(brushes[2] - brushes[1]) <= 20,
        "2.08: brushes fired at 4 / 2 / 1.55 kHz: %d / %d / %d", brushes[0], brushes[1],
        brushes[2]);
  CHECK(depth_sum[0] / 100 - depth_sum[1] / 100 < 3 && depth_sum[1] / 100 - depth_sum[0] / 100 < 3,
        "2.08: fire depth at 4 vs 2 kHz %.1f / %.1f", depth_sum[0] / 100, depth_sum[1] / 100);
  // Two samples over the limit are never enough on their own at 4 kHz (0.25
  // ms apart): a run needs INTENT_CONFIRM_US
  intent_state_t st;
  memset(&st, 0, sizeof(st));
  soul_key_t k = SOUL_KEY_DEFAULT;
  k.flags = SOUL_KEY_INTENT;
  uint32_t t = 1000;
  int samples_over = 0, fired_after = -1;
  for (int i = 0; i < 40; i++) {
    t += 250;
    const uint8_t d = (uint8_t)(i < 10 ? 0 : (i - 10) * 5); // 20 units/ms
    intent_step_cfm(&st, &k, 200, 0, 0, true, d, d, t, false, INTENT_CONFIRM_US);
    if (st.run)
      samples_over = st.run;
    if (st.pressed && fired_after < 0)
      fired_after = samples_over;
  }
  CHECK(fired_after == 3, "2.08: at 4 kHz a fast press fires on its 3rd sample over "
        "the limit (0.5 ms), not its 2nd (%d)", fired_after);
}

// Noise at rest with the scan twice as fast as the board's: never a press,
// even at the loosest Lowest point step (latency.md exp7: 79 false presses
// with 2.07's 4-sample window at 325 us frames)
static void test_208_fast_scan_noise(void) {
  for (int dtc = 0; dtc < 2; dtc++) {
    const uint32_t dt = dtc ? 325 : 250;
    lp_learned_t l = LP_LEARNED_DEFAULT;
    l.speed = LP_SPEED_MIN;
    soul_key_t u = SOUL_KEY_DEFAULT, e;
    uint8_t firm;
    lp_effective(&u, &l, 128, &e, &firm);
    intent_state_t st;
    memset(&st, 0, sizeof(st));
    uint32_t t = 1000;
    int fires = 0;
    t208_seed = 3;
    for (int i = 0; i < 40000; i++) {
      t += dt;
      // Sensor noise: about +-3 ADC counts = 0-4 travel units over the rest
      const uint8_t d = (uint8_t)(t208_rand() * 5);
      const bool was = st.pressed;
      intent_step_cfm(&st, &e, firm, 0, 0, true, soul_dead_zone(&e, d), d, t, false,
                      lp_confirm_us(&l));
      fires += st.pressed && !was;
    }
    CHECK(fires == 0, "2.08: noise at %u us frames, loosest step: %d presses", dt, fires);
  }
}

static void test_208_ladder(void) {
  // The ladder and the 2.07 values
  static const uint8_t limit[LP_SPEED_STEPS] = {4, 5, 6, 7, 8, 8, 10, 10, 12};
  static const uint32_t cfm[LP_SPEED_STEPS] = {480, 480, 480, 480, 480, 980, 980, 1480, 1480};
  for (uint8_t i = 0; i < LP_SPEED_STEPS; i++) {
    lp_learned_t l = LP_LEARNED_DEFAULT;
    l.speed = i;
    CHECK(lp_speed_limit(&l) == limit[i] && lp_confirm_us(&l) == cfm[i],
          "ladder step %u: %u units/ms %u us", i, lp_speed_limit(&l), lp_confirm_us(&l));
  }
  static const uint8_t from207[13] = {0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8};
  for (uint8_t v = 0; v <= 12; v++)
    CHECK(lp_step_from_limit(v) == from207[v], "2.07 limit %u -> step %u (%u)", v,
          from207[v], lp_step_from_limit(v));
  CHECK(lp_step_from_limit(40) == LP_SPEED_MAX, "2.07 limit 40 -> top step");
  // At the strict end the confirmation stops brushes a higher limit alone
  // does not: step 7 (limit 10, 1.5 ms) against 2.07's top (limit 12, 2
  // readings). Real presses from rest still all fire, early.
  int b7 = 0, b12 = 0, real_missed = 0;
  double real_depth = 0;
  t208_seed = 21;
  for (int i = 0; i < 200; i++) {
    const double d = 10 + t208_rand() * 20, tm = 2 + t208_rand() * 10;
    const uint32_t s = t208_seed;
    b7 += t208_stroke(500, 10, 1480, d, tm, 0, tm, 3) >= 0;
    t208_seed = s;
    b12 += t208_stroke(500, 12, 480, d, tm, 0, tm, 3) >= 0;
  }
  t208_seed = 23;
  for (int i = 0; i < 100; i++) {
    const double d = 64 + t208_rand() * 190, tm = 6 + t208_rand() * 9;
    const int f = t208_stroke(500, 10, 1480, d, tm, 40, tm, 3);
    if (f < 0)
      real_missed++;
    else
      real_depth += f;
  }
  printf("2.08 ladder: brushes fired of 200 at step 7 (10 units/ms, 1.5 ms) %d, at "
         "limit 12 / 0.5 ms %d; real presses at step 7 fire at %.1f on average\n",
         b7, b12, real_depth / 100);
  CHECK(b7 <= 4 && b7 * 4 < b12, "2.08 ladder: step 7 fired %d of 200 brushes (limit 12: %d)",
        b7, b12);
  // (about +1 ms; in Lowest point mode the firm point, 0.6 mm = 38, comes
  // first for most of them)
  CHECK(real_missed == 0 && real_depth / 100 <= 64,
        "2.08 ladder: real presses at step 7: %d missed, mean depth %.1f", real_missed,
        real_depth / 100);
}

static void lps_init_reach(lps_t *s, uint8_t ap) {
  lps_init(s, ap);
  lp_reset_key_as(&s->k, &s->l, true);
}

// Reach keys (abilities, Q E R F...) start two steps stricter: a finger
// arriving from a hover (15 units/ms) still fires low, a brush does not
static void test_208_reach_keys(void) {
  lps_t s;
  lps_init_reach(&s, 128);
  CHECK(s.k.base == LP_SPEED_DEFAULT + LP_REACH_STEPS && s.l.speed == s.k.base &&
            lp_speed_limit(&s.l) == 8,
        "reach key starts at step %u (limit %u)", s.l.speed, lp_speed_limit(&s.l));
  lps_t h;
  lps_init(&h, 128);
  CHECK(h.k.base == LP_SPEED_DEFAULT && h.l.speed == LP_SPEED_DEFAULT, "home key start");
  int worst = 0, worst_home = 0;
  for (int i = 0; i < 10; i++) {
    s.fired_at = h.fired_at = -1;
    lps_move(&s, 150, 10); // 15 units/ms, straight from a hover
    lps_move(&s, 150, 30);
    lps_move(&s, 0, 10);
    lps_move(&s, 0, 30);
    lps_move(&h, 150, 10);
    lps_move(&h, 150, 30);
    lps_move(&h, 0, 10);
    lps_move(&h, 0, 30);
    if (s.fired_at < 0 || s.fired_at > worst)
      worst = s.fired_at < 0 ? 999 : s.fired_at;
    if (h.fired_at > worst_home)
      worst_home = h.fired_at;
  }
  CHECK(worst <= worst_home + 2 && worst <= 24,
        "reach key: strikes at 15 units/ms fire by %d (home key %d)", worst, worst_home);
  const int f0 = s.fires;
  lps_ease(&s, 20, 5); // peaks at 7.5 units/ms
  lps_ease(&s, 0, 5);
  lps_move(&s, 0, 30);
  CHECK(s.fires == f0, "reach key: a brush to 0.3 mm does not fire");
  const int g0 = h.fires;
  lps_ease(&h, 20, 5);
  lps_ease(&h, 0, 5);
  lps_move(&h, 0, 30);
  CHECK(h.fires == g0 + 1, "home key: the same brush fires (the default step)");
  // 3.4: a reach key tends lower from its start like any other, as long
  // as its brushes are forgotten (until 3.3 it drifted back to its start)
  lps_init_reach(&s, 128);
  for (int i = 0; i < 6 * LP_LOWER_AFTER; i++)
    lps_press(&s, 128, 10, 40);
  CHECK(s.l.speed == LP_SPEED_MIN, "reach key: clean play takes it lower too (%u)", s.l.speed);
}

// Quick deliberate shallow taps (0.47 mm, held 50 ms) among brushes: every
// tap fires, the brushes are still learned (2.07 took such taps for
// misclicks and tightened until they never fired: misclicks.md 3.2)
static void test_208_taps_never_dropped(void) {
  lps_t s;
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  int missed = 0, rose = 0;
  uint8_t top = s.l.speed;
  for (int i = 0; i < 220; i++) {
    if (i % 11 == 10) {
      lps_ease(&s, 20, 5);
      lps_ease(&s, 0, 5);
      lps_move(&s, 0, 30);
    } else {
      const int before = s.fires;
      lps_tap(&s, 30, 3, 50, 4);
      missed += s.fires == before;
    }
    if (s.l.speed > top) {
      top = s.l.speed;
      rose++;
    }
  }
  CHECK(missed == 0, "2.08: quick shallow taps dropped: %d of 200", missed);
  // (the brushes are as deep as these taps, so they are not taken for
  // misclicks here: the usual depth is the taps')
  CHECK(s.k.misclicks <= 25 && rose >= 0,
        "2.08: misclicks %u, tightened %d times, step %u", s.k.misclicks, rose, s.l.speed);
  // A shallow press held 40 ms is meant; held 30 ms it can be a misclick
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  lps_tap(&s, 24, 5, 45, 5);
  CHECK(s.k.misclicks == 0, "2.08: a shallow press held 45 ms is not a misclick");
  lps_tap(&s, 24, 5, 20, 5);
  CHECK(s.k.misclicks == 1, "2.08: one held 20 ms is (%u)", s.k.misclicks);
  // "Only just fast enough" is judged on the fastest moment of the stroke:
  // a shallow tap that peaked far over the limit is not a misclick, even
  // though it fired right as it passed the limit
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  lps_tap(&s, 34, 2, 10, 3);
  CHECK(s.k.misclicks == 0 && s.k.presses == 9,
        "2.08: a quick tap peaking far over the limit is not a misclick (%u)", s.k.misclicks);
}

// A key tightened to the top by brushes, then a quick shallow tap that does
// not fire: that is a dropped press, and the key loosens at once
static void test_208_dropped_press_loosens(void) {
  lps_t s;
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  s.l.speed = LP_SPEED_MAX;
  const int before = s.fires;
  lps_tap(&s, 30, 4, 50, 4); // 0.47 mm, about 12 units/ms at its fastest
  CHECK(s.fires == before, "2.08: the tap does not fire at the top step");
  CHECK(s.k.missed == 1 && s.l.speed == LP_SPEED_MAX - LP_MISS_STEPS,
        "2.08: a dropped press loosens %d steps (%u, missed %u)", LP_MISS_STEPS,
        s.l.speed, s.k.missed);
  // A brush (no hold) and a slow sink do not count
  lps_init(&s, 128);
  s.l.speed = LP_SPEED_MAX;
  lps_ease(&s, 30, 5);
  lps_ease(&s, 0, 5);
  lps_move(&s, 0, 30);
  lps_move(&s, 30, 300);
  lps_move(&s, 30, 100);
  lps_move(&s, 0, 300);
  CHECK(s.k.missed == 0 && s.l.speed == LP_SPEED_MAX,
        "2.08: brushes and slow sinks are not dropped presses (%u)", s.k.missed);
}

// The misclick key: one speed step stricter at once, counted as a misclick,
// and the key is more careful: back to its start after LP_QUIET clean presses
static void test_208_mark_misclick(void) {
  lps_t s;
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  CHECK(lp_mark_misclick(&s.k, &s.l) && s.l.speed == LP_SPEED_DEFAULT + 1 &&
            s.k.misclicks == 1 && s.k.quiet[LP_K_SPEED] == 0 && (s.k.more.back & 3) == 1,
        "2.08 misclick key: one step (%u)", s.l.speed);
  int kept = 0;
  while (s.l.speed == LP_SPEED_DEFAULT + 1 && kept < 1000) {
    lps_tap(&s, 160, 14, 40, 14);
    kept++;
  }
  CHECK(kept > (int)LP_QUIET - 8 && kept <= (int)LP_QUIET,
        "2.08 misclick key: kept for %d presses, then a step lower (%u)", kept, s.l.speed);
  // 2.10: from the strictest step to firm only, and not past that
  s.l.speed = LP_SPEED_MAX;
  CHECK(lp_mark_misclick(&s.k, &s.l) && s.l.speed == LP_FIRM_ONLY,
        "2.10 misclick key: strictest step -> firm only");
  // (4.0: it still makes the key more careful, up to LP_BACK_MAX, and says
  // so; after that nothing is left to change)
  for (int i = 0; i < 4; i++)
    lp_mark_misclick(&s.k, &s.l);
  CHECK(!lp_mark_misclick(&s.k, &s.l) && s.l.speed == LP_FIRM_ONLY,
        "2.08 misclick key: not past the top");
}

// 2.10 event log: every stroke says why it ended, and what it changed
static void test_210_outcomes(void) {
  lps_t s;
  lps_init(&s, 128);
  lps_tap(&s, 160, 14, 40, 14);
  CHECK(s.k.outcome == LP_OUT_CLEAN && s.k.changed == 0 && s.k.fire_raw > 0,
        "2.10: a full press is clean (%u)", s.k.outcome);
  CHECK(s.k.start_us > 1000 && s.k.fire_us > s.k.start_us,
        "2.10: the stroke's start is kept");
  for (int i = 0; i < 7; i++)
    lps_tap(&s, 160, 14, 40, 14);
  // A brush that fires: caught as a misclick; the second one tightens
  lps_ease(&s, 20, 5);
  lps_ease(&s, 0, 5);
  lps_move(&s, 0, 30);
  CHECK(s.k.outcome == LP_OUT_MISCLICK && s.k.changed == 0,
        "2.10: a brush that fired is a misclick (%u/%u)", s.k.outcome, s.k.changed);
  lps_ease(&s, 20, 5);
  lps_ease(&s, 0, 5);
  lps_move(&s, 0, 30);
  CHECK(s.k.outcome == LP_OUT_MISCLICK && s.k.changed == LP_CHG_STRICTER,
        "2.10: the second one made the key stricter (%u/%u)", s.k.outcome, s.k.changed);
  // The same shallow press held: meant
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  lps_ease(&s, 20, 5);
  lps_move(&s, 20, 60);
  lps_ease(&s, 0, 5);
  lps_move(&s, 0, 30);
  CHECK(s.k.outcome == LP_OUT_MEANT, "2.10: a shallow press held is meant (%u)",
        s.k.outcome);
  // A dropped press loosens the key
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  s.l.speed = LP_SPEED_MAX;
  lps_tap(&s, 30, 4, 50, 4);
  CHECK(s.k.outcome == LP_OUT_DROPPED && s.k.changed == LP_CHG_LOOSER,
        "2.10: a dropped press (%u/%u)", s.k.outcome, s.k.changed);
  // A slow small brush that never fires: a brush; its rest grows
  lps_init(&s, 128);
  lps_move(&s, 12, 30);
  lps_move(&s, 0, 30);
  lps_move(&s, 0, 30);
  CHECK(s.k.outcome == LP_OUT_BRUSH && s.k.changed == LP_CHG_REST_UP,
        "2.10: a small slow movement is a brush (%u/%u)", s.k.outcome, s.k.changed);
  // A resting finger that sits still: rest
  lps_init(&s, 128);
  lps_move(&s, 8, 20);
  bool rest = false;
  for (int i = 0; i < 1100 && !rest; i++) {
    lps_move(&s, 8, 1);
    rest = s.k.outcome == LP_OUT_REST;
  }
  CHECK(rest && s.k.changed == LP_CHG_REST_UP,
        "2.10: a finger sitting still ends as rest (%u)", s.k.outcome);
  // A fast press held back (bump guard / neighbour shadow) that never
  // reaches the firm point
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  for (int i = 1; i <= 2 * 10; i++) {
    soul_key_t eff;
    uint8_t firm;
    lp_effective(&s.user, &s.l, s.ap, &eff, &firm);
    s.t += DT;
    s.d = (uint8_t)(i <= 10 ? i * 30 / 10 : (20 - i) * 30 / 10);
    intent_step_cfm(&s.st, &eff, firm, 0, 0, true, soul_dead_zone(&eff, s.d),
                    s.d, s.t, true, lp_confirm_us(&s.l));
    lp_feed(&s.k, &s.l, s.d, 0, &s.st, s.t);
  }
  lps_move(&s, 0, 30);
  CHECK(s.k.outcome == LP_OUT_HELD_BACK && s.fires == 8,
        "2.10: a fast press held back (%u)", s.k.outcome);
}

//--------------------------------------------------------------------+
// 2.10: live learning (firm only, trim, missed it)
//--------------------------------------------------------------------+

// A straight stroke down to `depth` in `ms`, 3 ms there, straight back up
static void lps_fast(lps_t *s, int depth, double ms) {
  lps_move(s, depth, ms);
  lps_move(s, depth, 3);
  lps_move(s, 0, ms);
  lps_move(s, 0, 30);
}

// Past the strictest step: "firm only". Nothing fires before the firm point,
// a press past it fires there, and the key steps back like any tighter step
static void test_210_firm_only(void) {
  lp_learned_t l = LP_LEARNED_DEFAULT;
  soul_key_t u = SOUL_KEY_DEFAULT, e;
  uint8_t firm;
  l.speed = LP_FIRM_ONLY;
  lp_effective(&u, &l, 128, &e, &firm);
  CHECK(lp_firm_only(&l) && e.it_point == firm && firm == LP_FIRM_DEFAULT &&
            e.it_speed == 12 && lp_confirm_us(&l) == 1480,
        "2.10 firm only: intent point on the firm point (%u/%u, limit %u)", e.it_point,
        firm, e.it_speed);
  CHECK(!lp_clamp(&l) && l.speed == LP_FIRM_ONLY, "2.10 firm only kept by lp_clamp");
  l.speed = LP_FIRM_ONLY + 1;
  CHECK(lp_clamp(&l) && l.speed == LP_SPEED_MAX, "2.10 a value past firm only -> top step");

  lps_t s;
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  // A fast stroke to 0.56 mm (15 units/ms), let go at once: fires at step 8
  // (over the limit long enough), not at firm only
  s.l.speed = LP_SPEED_MAX;
  int f = s.fires;
  lps_fast(&s, 36, 2.4);
  const int at_top = s.fires - f;
  s.l.speed = LP_FIRM_ONLY;
  f = s.fires;
  lps_fast(&s, 36, 2.4);
  CHECK(at_top == 1 && s.fires == f,
        "2.10 firm only: a fast 0.5 mm stroke fires at step 8 (%d), not at firm only (%d)",
        at_top, s.fires - f);
  // A real press goes past the firm point and fires there
  s.fired_at = -1;
  lps_tap(&s, 160, 12, 40, 12);
  CHECK(s.fired_at >= LP_FIRM_DEFAULT && s.fired_at <= LP_FIRM_DEFAULT + 6,
        "2.10 firm only: a real press fires at the firm point (%d)", s.fired_at);
  // Steps back to the strictest step after LP_QUIET clean presses at most
  // (it is over its start: what it saw does not hold it there)
  CHECK(s.k.more.ev[LP_K_SPEED] == LP_EV_SPEED_MAX, "3.4 firm only: the fast stroke was seen (%u)",
        s.k.more.ev[LP_K_SPEED]);
  int n = 0;
  while (s.l.speed == LP_FIRM_ONLY && n < 2000) {
    lps_tap(&s, 160, 14, 40, 14);
    n++;
  }
  CHECK(s.l.speed == LP_SPEED_MAX && n > (int)LP_QUIET / 2 && n <= (int)LP_QUIET,
        "2.10 firm only: back to step 8 after %d clean presses", n);
  s.k.more.ev[LP_K_SPEED] = 0;
  // A dropped press (fast, held 0.47 mm, under the firm point) loosens it
  s.l.speed = LP_FIRM_ONLY;
  f = s.fires;
  lps_tap(&s, 30, 4, 50, 4);
  CHECK(s.fires == f && s.l.speed == LP_FIRM_ONLY - LP_MISS_STEPS,
        "2.10 firm only: a dropped press loosens it (%u)", s.l.speed);
  // A reach key at the strictest step that still misclicks (two strokes
  // only just over the limit, shallow, not held, within the window): firm
  // only. (Rare: at 2 kHz only a narrow band of strokes does it. A home key's
  // misclicks must be under 12 units/ms: at step 8 it only gets there with
  // the misclick key.)
  lps_init_reach(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  s.l.speed = LP_SPEED_MAX;
  for (int i = 0; i < 2; i++)
    lps_fast(&s, 36, 3.0);
  CHECK(s.l.speed == LP_FIRM_ONLY,
        "2.10: still misclicking at the strictest step -> firm only (%u, misclicks %u)",
        s.l.speed, s.k.misclicks);
}

// The trim of a profile moves every key's step, inside the ladder
static void test_210_trim(void) {
  static const struct {
    uint8_t speed;
    int8_t trim;
    uint8_t want;
  } t[] = {{2, 0, 2}, {2, 4, 6}, {2, -4, 0}, {6, 4, 8}, {8, 1, 8},
           {LP_FIRM_ONLY, 0, LP_FIRM_ONLY}, {LP_FIRM_ONLY, 3, LP_FIRM_ONLY},
           {LP_FIRM_ONLY, -1, LP_SPEED_MAX}, {LP_FIRM_ONLY, -4, 5}, {0, -1, 0},
           {200, 0, LP_SPEED_MAX}};
  for (unsigned i = 0; i < sizeof(t) / sizeof(t[0]); i++)
    CHECK(lp_trim_step(t[i].speed, t[i].trim) == t[i].want,
          "2.10 trim: step %u %+d -> %u (want %u)", t[i].speed, t[i].trim,
          lp_trim_step(t[i].speed, t[i].trim), t[i].want);
}

// "Missed it": the last stroke that did not fire but may have been meant
static void test_210_missed(void) {
  lps_t s;
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_tap(&s, 160, 14, 40, 14);
  CHECK(!s.k.near, "2.10 missed: no candidate after presses that fired");
  // Small movement at rest (0.2 mm, slow): not a candidate
  lps_move(&s, 12, 40);
  lps_move(&s, 0, 40);
  lps_move(&s, 0, 30);
  CHECK(!s.k.near, "2.10 missed: rest movement is no candidate");
  // A slow shallow press to 0.5 mm (under the firm point): it did not fire
  s.l.speed = LP_SPEED_MAX;
  const int f = s.fires;
  lps_move(&s, 32, 60);
  lps_move(&s, 32, 30);
  lps_move(&s, 0, 60);
  lps_move(&s, 0, 30);
  CHECK(s.fires == f && s.k.near, "2.10 missed: a 0.5 mm press that did not fire is one");
  const uint16_t missed = s.k.missed;
  CHECK(lp_mark_missed(&s.k, &s.l) && s.l.speed == LP_SPEED_MAX - 1 && !s.k.near &&
            s.k.missed == missed + 1 && !(s.k.once & 1),
        "2.10 missed: one step looser (%u)", s.l.speed);
  // A press that fires clears it; firm only goes to the strictest step
  s.k.near = true;
  lps_tap(&s, 160, 14, 40, 14);
  CHECK(!s.k.near, "2.10 missed: a press that fired is no candidate");
  s.l.speed = LP_FIRM_ONLY;
  CHECK(lp_mark_missed(&s.k, &s.l) && s.l.speed == LP_SPEED_MAX, "2.10 missed: firm only -> 8");
  // At the loosest step: the firm point a step shallower, down to its least
  s.l.speed = LP_SPEED_MIN;
  s.l.firm = LP_FIRM_DEFAULT;
  CHECK(lp_mark_missed(&s.k, &s.l) && s.l.firm == LP_FIRM_DEFAULT - LP_FIRM_STEP,
        "2.10 missed: loosest step -> firm point shallower (%u)", s.l.firm);
  s.l.firm = LP_FIRM_MIN;
  CHECK(!lp_mark_missed(&s.k, &s.l) && s.l.firm == LP_FIRM_MIN, "2.10 missed: not past the least");
}

// What is learned changes only at the end of a stroke, never while the key
// is down; and a long session stays inside the bounds and settles (steps per
// 1,000 presses), with 0, 5 and 20 % brushes
static void test_210_soak(void) {
  static const int brush_pct[] = {0, 5, 20};
  for (unsigned b = 0; b < 3; b++) {
    lps_t s;
    lps_init(&s, 116);
    s.rt_down = s.rt_up = 11;
    t208_seed = 1000 + b;
    int changed_pressed = 0, changes = 0, worst_block = 0, block = 0;
    uint8_t lo = 255, hi = 0;
    lp_learned_t prev = s.l;
    for (int i = 0; i < 12000; i++) {
      const bool brush = t208_rand() * 100 < brush_pct[b];
      const double depth = brush ? 10 + t208_rand() * 20 : 60 + t208_rand() * 180;
      const double down = brush ? 2 + t208_rand() * 8 : 8 + t208_rand() * 14;
      const double hold = brush ? 0 : 20 + t208_rand() * 120;
      const int steps = (int)((down + hold + down) * 1000 / DT) + 60;
      for (int j = 0; j < steps; j++) {
        const double ms = j * (double)DT / 1000.0;
        double p = ms < down ? depth * ms / down
                   : ms < down + hold ? depth
                   : ms < 2 * down + hold ? depth * (1 - (ms - down - hold) / down)
                                          : 0;
        soul_key_t eff;
        uint8_t firm;
        lp_effective(&s.user, &s.l, s.ap, &eff, &firm);
        s.t += DT;
        s.d = (uint8_t)(p + 0.5);
        const uint8_t rt = lp_rt(&s.k, s.rt_up);
        intent_step_cfm(&s.st, &eff, firm, rt, rt, true,
                        soul_dead_zone(&eff, s.d), s.d, s.t, false, lp_confirm_us(&s.l));
        const bool down_now = s.st.pressed;
        lp_feed(&s.k, &s.l, s.d, rt, &s.st, s.t);
        if (memcmp(&prev, &s.l, sizeof(prev)) != 0) {
          changed_pressed += down_now;
          if (s.l.speed != prev.speed || s.l.firm != prev.firm)
            block++, changes++;
          prev = s.l;
        }
      }
      if (s.l.speed < lo)
        lo = s.l.speed;
      if (s.l.speed > hi)
        hi = s.l.speed;
      if (i % 1000 == 999) {
        if (block > worst_block)
          worst_block = block;
        block = 0;
      }
    }
    printf("2.10 soak, %d%% brushes: step %u..%u, firm %u, %d changes in 12,000 strokes, "
           "most in 1,000: %d\n", brush_pct[b], lo, hi, s.l.firm, changes, worst_block);
    CHECK(changed_pressed == 0, "2.10 soak %d%%: learned values changed while pressed %d times",
          brush_pct[b], changed_pressed);
    CHECK(hi <= LP_FIRM_ONLY && s.l.firm >= LP_FIRM_MIN && s.l.firm <= LP_FIRM_MAX &&
              s.l.rest <= LP_REST_MAX,
          "2.10 soak %d%%: inside the bounds", brush_pct[b]);
    CHECK(worst_block <= 40, "2.10 soak %d%%: at most 40 step changes per 1,000 strokes (%d)",
          brush_pct[b], worst_block);
  }
}

//--------------------------------------------------------------------+
// Neighbour shadow
//--------------------------------------------------------------------+

#include "../fw/keyboards/mad68he-limited/soul_neighbours.h"

static void test_208_neighbour_table(void) {
  static const uint8_t pos[SOUL_NEIGHBOURS_KEYS][3] = SOUL_KEY_POS_QUARTERS;
  static const soul_nb_t gen[SOUL_NEIGHBOURS_KEYS] = SOUL_NEIGHBOURS;
  static soul_nb_t nb[SOUL_NEIGHBOURS_KEYS];
  const uint32_t with =
      soul_nb_build(nb, SOUL_NEIGHBOURS_KEYS, &pos[0][0], &pos[0][1], &pos[0][2], 3);
  CHECK(with == SOUL_NEIGHBOURS_KEYS && memcmp(nb, gen, sizeof(nb)) == 0,
        "the firmware's neighbour builder gives the generated MAD68 table (%u keys)", with);
  // Both ways, never itself
  bool sym = true;
  for (uint32_t a = 0; a < SOUL_NEIGHBOURS_KEYS; a++)
    for (uint32_t j = 0; j < SOUL_NB_MAX && nb[a][j] != SOUL_NB_NONE; j++) {
      const uint8_t b = nb[a][j];
      bool back = false;
      for (uint32_t m = 0; m < SOUL_NB_MAX; m++)
        back |= nb[b][m] == a;
      sym &= back && b != a;
    }
  CHECK(sym, "neighbour table goes both ways");
  // S (32): A, D, W, E, Z, X; W (17): Q, E, S, 2, 3, A
  static const uint8_t s_nb[] = {31, 33, 17, 18, 45, 46};
  static const uint8_t w_nb[] = {16, 18, 32, 2, 3, 31};
  for (uint32_t i = 0; i < 6; i++) {
    bool fs = false, fw = false;
    for (uint32_t j = 0; j < SOUL_NB_MAX; j++) {
      fs |= nb[32][j] == s_nb[i];
      fw |= nb[17][j] == w_nb[i];
    }
    CHECK(fs && fw, "S and W neighbours (%u, %u)", s_nb[i], w_nb[i]);
  }
  CHECK(nb[32][6] == SOUL_NB_NONE, "S has 6 neighbours");
  // No positions: no neighbours
  static const uint8_t none[4][3] = {{0}};
  soul_nb_t nb0[4];
  CHECK(soul_nb_build(nb0, 4, &none[0][0], &none[0][1], &none[0][2], 3) == 0 &&
            nb0[0][0] == SOUL_NB_NONE,
        "no positions, no neighbours");
}

// A row of keys, each with Intent Trigger at the lowest point; key j's
// travel comes from a function of time
enum { NBS_N = 8 };
typedef struct {
  intent_state_t st[NBS_N];
  soul_key_t k;
  soul_shadow_t sh;
  soul_bump_t bump;
  soul_nb_t nb[NBS_N];
  uint32_t t;
  int fired_at[NBS_N];
  bool early[NBS_N]; // that first fire was early (Intent Trigger)
  double fired_ms[NBS_N];
  bool shadow_on;
} nbs_t;

static bool nbs_exempt_01(uint8_t a, uint8_t b) {
  return (a == 0 && b == 1) || (a == 1 && b == 0);
}

static void nbs_init(nbs_t *s, bool shadow_on) {
  memset(s, 0, sizeof(*s));
  soul_key_t k = SOUL_KEY_DEFAULT;
  k.flags = SOUL_KEY_INTENT;
  k.it_point = SOUL_ULTRA_POINT;
  k.top_dz = 3;
  s->k = k;
  // Key 0 is everyone's neighbour (a pressed key in the middle)
  memset(s->nb, SOUL_NB_NONE, sizeof(s->nb));
  for (uint8_t j = 1; j < NBS_N; j++) {
    s->nb[0][j - 1] = j;
    s->nb[j][0] = 0;
  }
  s->t = 1000;
  s->shadow_on = shadow_on;
  for (int j = 0; j < NBS_N; j++)
    s->fired_at[j] = -1;
}

static void nbs_step(nbs_t *s, const double *pos, int n, double ms,
                     soul_shadow_exempt_t ex) {
  s->t += DT;
  soul_bump_begin(&s->bump, s->t);
  soul_shadow_begin(&s->sh, s->shadow_on ? s->nb : NULL, (uint32_t)n, ex, s->t);
  for (int j = 0; j < n; j++) {
    int r = (int)(pos[j] + 0.5) + (int)(t208_rand() * 4);
    if (r > 255)
      r = 255;
    const uint8_t raw = (uint8_t)r;
    const bool sh = soul_shadowed(&s->sh, (uint32_t)j);
    intent_step_cfm(&s->st[j], &s->k, 38, 11, 11, true, soul_dead_zone(&s->k, raw), raw,
                    s->t, s->bump.active || sh, INTENT_CONFIRM_US);
    if (!sh)
      soul_bump_note(&s->bump, &s->st[j]);
    soul_shadow_note(&s->sh, (uint32_t)j, raw, s->st[j].speed.last);
    if (s->st[j].pressed && s->fired_at[j] < 0) {
      s->fired_at[j] = raw;
      s->early[j] = s->st[j].by_intent;
      s->fired_ms[j] = ms;
    }
  }
  soul_bump_end(&s->bump, s->t);
}

// Eased press from rest starting at `off` ms: down in T, held 80 ms, up in T
static double nbs_pos(double D, double T, double off, double ms) {
  ms -= off;
  if (ms < 0)
    return 0;
  if (ms < T)
    return D * t208_smooth(ms / T);
  if (ms < T + 80)
    return D;
  return D * (1 - t208_smooth((ms - T - 80) / T));
}

// A finger pulled along by a deep press next to it, at 5-20 % of its travel
// (under the firm point): with the shadow none fires (2.07: 452 of 4,000
// in the simulation); the pressed key itself still fires low
static void test_208_shadow_sympathetic(void) {
  int fired[2] = {0, 0}, main_late = 0;
  t208_seed = 5;
  for (int i = 0; i < 2000; i++) {
    const double D = 100 + t208_rand() * 155, T = 5 + t208_rand() * 15;
    const double sc = 0.05 + t208_rand() * 0.15;
    if (sc * D >= 34)
      continue;
    int main_at[2];
    for (int on = 0; on < 2; on++) {
      const uint32_t seed = t208_seed;
      nbs_t s;
      nbs_init(&s, on);
      for (double ms = -30; ms < 200; ms += DT / 1000.0) {
        const double p0 = nbs_pos(D, T, 0, ms);
        const double pos[2] = {p0, sc * p0};
        nbs_step(&s, pos, 2, ms, NULL);
      }
      fired[on] += s.fired_at[1] >= 0;
      main_at[on] = s.fired_at[0];
      if (!on)
        t208_seed = seed;
    }
    main_late += main_at[1] != main_at[0];
  }
  printf("2.08 shadow: sympathetic neighbour fires without / with it: %d / %d\n", fired[0],
         fired[1]);
  CHECK(fired[0] > 50 && fired[1] == 0, "shadow: sympathetic fires %d -> %d", fired[0],
        fired[1]);
  CHECK(main_late == 0, "shadow: the pressed key fires exactly as without it (%d differ)",
        main_late);
}

// Two keys pressed on purpose (a chord, the second starting 10 ms before to
// 10 ms after the first): the shadow costs little (simulation: +0.14 ms on
// average, 14 % delayed)
static void test_208_shadow_chords(void) {
  double extra = 0, worst = 0;
  int n = 0, later = 0, lost = 0;
  t208_seed = 9;
  for (int i = 0; i < 1500; i++) {
    const double D0 = 100 + t208_rand() * 155, T0 = 5 + t208_rand() * 15;
    const double D1 = 60 + t208_rand() * 195, T1 = 5 + t208_rand() * 20,
                 off = -10 + t208_rand() * 20;
    double ms_fire[2];
    for (int on = 0; on < 2; on++) {
      const uint32_t seed = t208_seed;
      nbs_t s;
      nbs_init(&s, on);
      for (double ms = -30; ms < 250; ms += DT / 1000.0) {
        const double pos[2] = {nbs_pos(D0, T0, 0, ms), nbs_pos(D1, T1, off, ms)};
        nbs_step(&s, pos, 2, ms, NULL);
      }
      ms_fire[on] = s.fired_at[1] >= 0 ? s.fired_ms[1] : -1e9;
      if (!on)
        t208_seed = seed;
    }
    if (ms_fire[0] < -1e8)
      continue;
    if (ms_fire[1] < -1e8) {
      lost++;
      continue;
    }
    const double c = ms_fire[1] - ms_fire[0];
    extra += c;
    n++;
    later += c > 0.01;
    if (c > worst)
      worst = c;
  }
  printf("2.08 shadow: chords: extra delay %.3f ms on average, %d of %d later, worst %.1f "
         "ms, lost %d\n", extra / n, later, n, worst, lost);
  CHECK(lost == 0, "shadow: a chord key never lost (%d)", lost);
  CHECK(extra / n <= 0.35 && worst <= 5.0, "shadow: chord delay %.3f ms, worst %.1f",
        extra / n, worst);
}

static void test_208_shadow_rules(void) {
  // The rule
  CHECK(soul_shadow_rule(5, 20, 40, 60) && !soul_shadow_rule(5, 20, 40, 59) &&
            !soul_shadow_rule(12, 20, 39, 300) && soul_shadow_rule(12, 20, 40, 300),
        "shadow rule: 3x as fast (at least 3 units/ms) and 3x + 4 as deep");
  CHECK(!soul_shadow_rule(0, 0, 3, 200), "shadow: a neighbour under 4 units never shadows");
  // A held neighbour (still) never shadows: W held, D tapped
  int at[2];
  for (int on = 0; on < 2; on++) {
    t208_seed = 31;
    nbs_t s;
    nbs_init(&s, on);
    for (double ms = 0; ms < 60; ms += 0.5) {
      const double pos[2] = {nbs_pos(200, 8, 0, ms < 30 ? ms : 30), 0};
      nbs_step(&s, pos, 2, ms, NULL);
    }
    for (double ms = 60; ms < 120; ms += 0.5) {
      const double pos[2] = {200, nbs_pos(160, 12, 62, ms)};
      nbs_step(&s, pos, 2, ms, NULL);
    }
    at[on] = s.fired_at[1];
  }
  CHECK(at[1] >= 0 && at[1] == at[0] && at[1] <= 26,
        "shadow: a key next to a held key taps as low as without it (%d / %d)", at[1], at[0]);
  // Exempt pair (SOCD / movement keys): the sympathetic one fires as before
  int fired = 0;
  t208_seed = 5;
  for (int i = 0; i < 300; i++) {
    const double D = 200, T = 5 + t208_rand() * 5, sc = 0.14;
    nbs_t e;
    nbs_init(&e, true);
    for (double ms = -30; ms < 150; ms += 0.5) {
      const double p0 = nbs_pos(D, T, 0, ms);
      const double pos[2] = {p0, sc * p0};
      nbs_step(&e, pos, 2, ms, nbs_exempt_01);
    }
    fired += e.fired_at[1] >= 0;
  }
  CHECK(fired > 0, "shadow: never between an exempt pair (%d fired)", fired);
  // Off: nothing shadowed
  nbs_t o;
  nbs_init(&o, false);
  o.sh.v[0] = 500;
  o.sh.d[0] = 200;
  soul_shadow_begin(&o.sh, NULL, 2, NULL, 2000);
  CHECK(!soul_shadowed(&o.sh, 1), "shadow off: no table, nothing shadowed");
  // A key without a speed tracker still leads (speed from the change between
  // scans)
  soul_shadow_t sh;
  memset(&sh, 0, sizeof(sh));
  soul_shadow_begin(&sh, NULL, 2, NULL, 1000);
  soul_shadow_note(&sh, 0, 0, SOUL_SPEED_UNKNOWN);
  soul_shadow_begin(&sh, NULL, 2, NULL, 1500);
  soul_shadow_note(&sh, 0, 20, SOUL_SPEED_UNKNOWN);
  CHECK(sh.v[0] >= 16 * 15 && sh.d[0] == 20, "shadow: untracked key's speed %d", sh.v[0]);
}

// One hard press with 6 neighbours pulled along at 15 %: no neighbour fires
// and the bump guard does not trip (2.07: they fired, or tripped the guard
// in 12-26 % of trials)
static void test_208_shadow_bump(void) {
  int trips = 0, fires = 0;
  t208_seed = 17;
  for (int i = 0; i < 200; i++) {
    nbs_t s;
    nbs_init(&s, true);
    const double D = 200 + t208_rand() * 55, T = 5 + t208_rand() * 5;
    for (double ms = -20; ms < 150; ms += 0.5) {
      double pos[7];
      pos[0] = nbs_pos(D, T, 0, ms);
      for (int j = 1; j < 7; j++)
        pos[j] = 0.15 * pos[0];
      nbs_step(&s, pos, 7, ms, NULL);
    }
    trips += s.bump.trips;
    for (int j = 1; j < 7; j++)
      fires += s.fired_at[j] >= 0 && s.early[j];
  }
  CHECK(trips == 0 && fires == 0, "shadow + bump guard: %d trips, %d early neighbour fires",
        trips, fires);
}

//--------------------------------------------------------------------+
// Per-key noise
//--------------------------------------------------------------------+

static void test_208_noise(void) {
  soul_noise_t z;
  soul_noise_reset(&z);
  uint32_t t = 1000;
  CHECK(soul_noise_p2p(&z) == 0 && soul_noise_sd10(&z) == 0 && z.deep == 0, "noise: empty");
  // Idle readings 2000 +- 3 (a square wave: sd 3)
  for (int i = 0; i < 1000; i++) {
    t += 650;
    soul_noise_feed(&z, (uint16_t)(i & 1 ? 2003 : 1997), (uint8_t)(i & 1 ? 2 : 0), false, t);
  }
  CHECK(soul_noise_p2p(&z) == 6 && soul_noise_sd10(&z) >= 29 && soul_noise_sd10(&z) <= 30,
        "noise: peak-to-peak %u sd x10 %u", soul_noise_p2p(&z), soul_noise_sd10(&z));
  CHECK(z.deep == 2, "noise: deepest movement at rest %u", z.deep);
  // A brush to 30 and back: the deepest unpressed movement; neither its
  // readings, nor the 50 ms before (its start) or after it are idle
  for (int i = 0; i < 200; i++) {
    t += 650;
    soul_noise_feed(&z, 2000, 0, false, t);
  }
  const uint16_t n0 = z.n;
  for (int i = 0; i <= 30; i++) {
    t += 650;
    const int d = i <= 15 ? i * 2 : (30 - i) * 2;
    soul_noise_feed(&z, (uint16_t)(2000 + d * 8), (uint8_t)d, false, t);
  }
  CHECK(z.deep == 30, "noise: brush depth %u", z.deep);
  CHECK(z.n == n0 && soul_noise_p2p(&z) == 6, "noise: a brush is not noise (%u, %u)",
        z.n - n0, soul_noise_p2p(&z));
  for (int i = 0; i < 200; i++) {
    t += 650;
    soul_noise_feed(&z, 2000, 0, false, t);
  }
  CHECK(z.n - n0 > 50 && z.n - n0 < 200 - 70, "noise: idle again after it (%u)", z.n - n0);
  // A press deeper than anything: not an unpressed movement
  for (int i = 0; i < 100; i++) {
    t += 650;
    const int d = i < 50 ? i * 4 : (100 - i) * 4;
    soul_noise_feed(&z, (uint16_t)(2000 + d * 3), (uint8_t)d, d >= 20, t);
  }
  t += 650;
  soul_noise_feed(&z, 2000, 0, false, t);
  CHECK(z.deep == 30, "noise: a press is not counted as unpressed (%u)", z.deep);
  CHECK(soul_noise_p2p(&z) == 6, "noise: press readings not idle (%u)", soul_noise_p2p(&z));
  // Reset: a new measurement
  soul_noise_reset(&z);
  CHECK(z.n == 0 && z.deep == 0 && soul_noise_p2p(&z) == 0, "noise: reset");
  // Saturates instead of wrapping
  for (int i = 0; i < 70000; i++) {
    t += 650;
    soul_noise_feed(&z, (uint16_t)(2000 + (i % 3)), 0, false, t);
  }
  CHECK(z.n == 0xFFFF && soul_noise_sd10(&z) >= 7 && soul_noise_sd10(&z) <= 9,
        "noise: long run %u sd %u", z.n, soul_noise_sd10(&z));
}

// 2.09 hold guard: a held key (W while walking) does not let go on a small
// wobble of the finger, and still lets go quickly on a real let-go
static uint32_t hold_letgo_us(sim_t *s, int to, double ms) {
  // Time from the start of the move to the let-go (0 = none)
  const uint32_t t0 = s->t;
  s->released_at = -1;
  int from = s->d;
  int steps = (int)(ms * 1000 / DT);
  for (int i = 1; i <= steps; i++) {
    bool before = s->st.pressed;
    s->t += DT;
    s->d = (uint8_t)(from + (to - from) * i / steps);
    bool now = intent_step_rt(&s->st, &s->k, s->ap, s->rt_down, s->rt_up,
                              s->cont, s->d, s->d, s->t, false);
    if (before && !now)
      return s->t - t0;
  }
  return 0;
}

static void test_hold_guard(void) {
  CHECK(SOUL_HOLD_LIFT == 16 && SOUL_HOLD_BOTTOM == 10, "hold guard: 0.25 mm / 0.15 mm on 4 mm (%d, %d)", SOUL_HOLD_LIFT, SOUL_HOLD_BOTTOM);
  sim_t s;
  // Rapid Trigger 0.06 mm (the least Auto optimise sets), W held at 200
  for (int cont = 0; cont < 2; cont++) {
    sim_init(&s, 73);
    s.rt_down = s.rt_up = 4;
    s.cont = cont;
    sim_move(&s, 200, 15);
    sim_move(&s, 200, 1000);
    CHECK(s.st.pressed, "hold: W held 1 s");
    // The finger floats up 12 units (0.19 mm) over 0.3 s, and wobbles
    sim_move(&s, 188, 300);
    for (int i = 0; i < 20; i++) {
      sim_move(&s, 192, 40);
      sim_move(&s, 186, 40);
    }
    CHECK(s.st.pressed, "hold: a slow float of 0.22 mm keeps W held (cont %d)", cont);
    // Pressure change while held: quick small eases of 3 units
    for (int i = 0; i < 20; i++) {
      sim_move(&s, 189, 2);
      sim_move(&s, 186, 2);
    }
    CHECK(s.st.pressed, "hold: quick 3-unit eases keep W held");
    // A real let-go (the spring, about 15 units/ms): within 1 ms
    const uint32_t us = hold_letgo_us(&s, 0, 12);
    CHECK(us > 0 && us <= 1000, "hold: a real let-go after a hold within 1 ms (%u us)", us);
  }
  // The same let-go without a hold (a tap): as before, within 0.5 ms
  sim_init(&s, 73);
  s.rt_down = s.rt_up = 4;
  sim_move(&s, 200, 15);
  sim_move(&s, 200, 50);
  {
    const uint32_t us = hold_letgo_us(&s, 0, 12);
    CHECK(us > 0 && us <= 500, "tap: let-go within 0.5 ms (%u us)", us);
  }
  // Without the guard the float would have let go: a tap's slow rise
  sim_init(&s, 73);
  s.rt_down = s.rt_up = 4;
  sim_move(&s, 200, 15);
  sim_move(&s, 194, 60);
  CHECK(!s.st.pressed, "tap: a slow rise of 6 lets go (no hold yet)");
  // Bottomed out and held: easing off the pressure (255 -> 246, quick) is
  // not a lift
  sim_init(&s, 73);
  s.rt_down = s.rt_up = 4;
  sim_move(&s, 255, 20);
  sim_move(&s, 255, 500);
  for (int i = 0; i < 10; i++) {
    sim_move(&s, 246, 1);
    sim_move(&s, 255, 1);
  }
  sim_move(&s, 246, 1);
  CHECK(s.st.pressed, "hold: easing off at the bottom keeps W held");
  {
    const uint32_t us = hold_letgo_us(&s, 0, 16);
    CHECK(us > 0 && us <= 1000, "hold: let-go from the bottom within 1 ms (%u us)", us);
  }
  // A clear slow rise of a held key still lets go (0.25 mm)
  sim_init(&s, 73);
  s.rt_down = s.rt_up = 4;
  sim_move(&s, 200, 15);
  sim_move(&s, 200, 500);
  sim_move(&s, 150, 2000);
  CHECK(!s.st.pressed && s.released_at == 200 - SOUL_HOLD_LIFT, "hold: slow rise lets go at 0.25 mm (at %d)", s.released_at);
  // Rapid Trigger larger than the guard: unchanged (rt_up 30)
  sim_init(&s, 73);
  s.rt_down = 11; s.rt_up = 30;
  sim_move(&s, 200, 15);
  sim_move(&s, 200, 500);
  sim_move(&s, 150, 2000);
  CHECK(s.released_at == 169, "hold: rt_up 30 still lets go after 31 (at %d)", s.released_at);
  // Intent Trigger alone (quick lift): a held key's quick small ease of 10
  // at 2 units/ms stays held, a real let-go goes
  sim_init(&s, 73);
  sim_move(&s, 200, 15);
  sim_move(&s, 200, 500);
  sim_move(&s, 190, 5);
  CHECK(s.st.pressed, "hold (IT): an ease of 10 at 2 units/ms stays held");
  {
    const uint32_t us = hold_letgo_us(&s, 0, 12);
    CHECK(us > 0 && us <= 1000, "hold (IT): real let-go within 1 ms (%u us)", us);
  }
  // soul_letgo itself
  CHECK(soul_letgo(100, 95, 5, 0, 0, false), "letgo: RT, not held, rise 5 of 5");
  CHECK(!soul_letgo(100, 96, 5, 0, 0, false), "letgo: RT, rise 4 of 5");
  CHECK(!soul_letgo(100, 95, 5, -16, 0, true), "letgo: held, slow rise 5");
  CHECK(soul_letgo(100, 95, 5, -SOUL_LETGO_SPEED, 0, true), "letgo: held, quick rise 5");
  CHECK(soul_letgo(100, 100 - SOUL_HOLD_LIFT, 5, 0, 0, true), "letgo: held, slow rise of the hold lift");
  CHECK(!soul_letgo(100, 100 - SOUL_HOLD_LIFT, 8, 0, 6 * 16, true), "letgo: held, Intent quick lift needs speed");
  CHECK(!soul_letgo(255, 250, 4, -200, 0, true), "letgo: held at the bottom, 5 up is no lift");
  CHECK(soul_letgo(255, 240, 4, -200, 0, true), "letgo: held at the bottom, out of the bottom zone");
}

// 2.10: Rapid Trigger (not Continuous) with the finger sitting right on the
// point a slow press fired at, the reading flickering by one unit: one press,
// no chatter (the reset point has the plain key's hysteresis while pressed)
static void test_210_reset_chatter(void) {
  for (int intent = 0; intent < 2; intent++) {
    soul_key_t key = SOUL_KEY_DEFAULT;
    key.flags = intent ? SOUL_KEY_INTENT : 0;
    const uint8_t act = 40;
    intent_state_t st;
    memset(&st, 0, sizeof st);
    uint32_t t = 1000000;
    bool p = false;
    // Slow: 1 unit per 645 us (1.55 units/ms), under every speed limit
    for (uint8_t d = 0; d <= act && !p; d++) {
      t += 645;
      p = intent_step_cfm(&st, &key, act, 11, 11, false, d, d, t, false,
                          INTENT_CONFIRM_US);
    }
    CHECK(p && !st.by_intent, "2.10 chatter: slow press fires at the firm point");
    int presses = 0;
    bool was = p;
    for (int i = 0; i < 1000; i++) {
      t += 645;
      const uint8_t x = (uint8_t)(act - (i & 1));
      p = intent_step_cfm(&st, &key, act, 11, 11, false, x, x, t, false,
                          INTENT_CONFIRM_US);
      presses += p && !was;
      was = p;
    }
    CHECK(presses == 0 && p,
          "2.10 chatter: 1-unit flicker on the firm point for 0.65 s (intent %d): "
          "%d extra presses", intent, presses);
    // A real let-go still lets go, at most 6 units under the point
    int out = -1;
    for (int d = act; d >= 0 && out < 0; d--) {
      t += 645;
      if (!intent_step_cfm(&st, &key, act, 11, 11, false, (uint8_t)d,
                           (uint8_t)d, t, false, INTENT_CONFIRM_US))
        out = d;
    }
    CHECK(out >= act - 6, "2.10 chatter: slow let-go at %d (point %u)", out, act);
  }
  printf("2.10 reset chatter: 1-unit flicker on the firm point (Rapid Trigger 11/11, "
         "not Continuous, with and without Intent): 0 extra presses\n");
}

// 2.10: Lowest point mode, a shallow press held and then relaxed slowly so
// the finger rests lightly at the top: the key lets go once it is back under
// the lowest point (it stayed held, "W keeps walking")
static int shallow_hold(uint8_t depth, uint8_t rest_at, uint32_t hold_ms) {
  soul_key_t user = SOUL_KEY_DEFAULT;
  user.flags = SOUL_KEY_INTENT;
  lp_learned_t l = LP_LEARNED_DEFAULT;
  soul_key_t k;
  uint8_t firm = 116;
  lp_effective(&user, &l, 116, &k, &firm);
  intent_state_t st;
  memset(&st, 0, sizeof st);
  uint32_t t = 5000000;
  bool p = false;
#define SH_STEP(raw)                                                           \
  do {                                                                         \
    t += 645;                                                                  \
    const uint8_t r_ = (raw);                                                  \
    p = intent_step_cfm(&st, &k, firm, 11, 11, true, soul_dead_zone(&k, r_),   \
                        r_, t, false, lp_confirm_us(&l));                      \
  } while (0)
  for (int i = 0; i < 20; i++)
    SH_STEP(0);
  for (int i = 1; i <= 2; i++)
    SH_STEP((uint8_t)(depth * i / 2)); // a fast press, 1.3 ms
  for (uint32_t i = 0; i < hold_ms * 1000 / 645; i++)
    SH_STEP(depth);
  if (!p)
    return -1;
  for (int i = 1; i <= 30; i++) // a slow relax over ~20 ms
    SH_STEP((uint8_t)(depth - (depth - rest_at) * i / 30));
  for (int i = 0; i < 1550; i++) // the finger rests there 1 s, +-1
    SH_STEP((uint8_t)(rest_at + (i % 3) - 1));
#undef SH_STEP
  return p;
}

static void test_210_shallow_hold_lets_go(void) {
  const uint8_t point = lp_point(&(lp_learned_t)LP_LEARNED_DEFAULT);
  int n = 0;
  for (uint32_t hold = 60; hold <= 300; hold += 240)
    for (uint8_t depth = 13; depth <= 26; depth = (uint8_t)(depth + 6))
      for (uint8_t at = 3; at < point; at++) {
        const int r = shallow_hold(depth, at, hold);
        CHECK(r == 0, "2.10 shallow hold: %u held %u ms, finger resting at %u "
                      "(lowest point %u): %s", depth, hold, at, point,
              r < 0 ? "never fired" : "stuck");
        n++;
      }
  printf("2.10 shallow hold (Lowest point mode): %d cases of a 0.2-0.4 mm press held "
         "and a finger resting under the lowest point %u: every one lets go\n", n, point);
}

//--------------------------------------------------------------------+
// 2.10 speed: less work per key and frame, same results
//--------------------------------------------------------------------+

// The speed as 2.09 worked it out (64-bit division)
static int32_t speed_scale_209(int32_t dd, uint32_t dt) {
  return (int32_t)((int64_t)dd * 16000 / (int64_t)dt);
}

static void test_210_speed_scale(void) {
  // Every travel difference a uint8 distance can give, against every dt up
  // to 65,536 us, then a dense geometric sweep to the top of uint32 and the
  // edges (the 32-bit product's limit, INT32_MAX and past it)
  uint64_t n = 0, bad = 0;
  int32_t bad_dd = 0;
  uint32_t bad_dt = 0;
  for (int32_t dd = -255; dd <= 255; dd++) {
    for (uint32_t dt = 1; dt <= 65536u; dt++) {
      n++;
      if (soul_speed_scale(dd, dt) != speed_scale_209(dd, dt)) {
        bad++;
        bad_dd = dd;
        bad_dt = dt;
      }
    }
    for (double x = 65536.0; x < 4294967296.0; x *= 1.0007) {
      const uint32_t dt = (uint32_t)x;
      n++;
      if (soul_speed_scale(dd, dt) != speed_scale_209(dd, dt)) {
        bad++;
        bad_dd = dd;
        bad_dt = dt;
      }
    }
    const uint32_t edges[] = {4079999u, 4080000u, 4080001u, 0x7FFFFFFEu,
                              0x7FFFFFFFu, 0x80000000u, 0x80000001u,
                              0xFFFFFFFEu, 0xFFFFFFFFu};
    for (uint32_t i = 0; i < sizeof(edges) / sizeof(edges[0]); i++) {
      n++;
      if (soul_speed_scale(dd, edges[i]) != speed_scale_209(dd, edges[i])) {
        bad++;
        bad_dd = dd;
        bad_dt = edges[i];
      }
    }
  }
  CHECK(bad == 0, "speed: 32-bit differs from 64-bit in %llu of %llu (dd %d dt %u)",
        (unsigned long long)bad, (unsigned long long)n, (int)bad_dd, bad_dt);
  CHECK(n > 511u * 65536u, "speed: sweep too small %llu", (unsigned long long)n);
}

// Noise measured on about one scan in 4, at random scans: the same deepest
// movement, the same peak-to-peak, the same spread within rounding
static uint32_t t210_rng = 12345;
static uint32_t t210_next(void) {
  t210_rng ^= t210_rng << 13;
  t210_rng ^= t210_rng >> 17;
  t210_rng ^= t210_rng << 5;
  return t210_rng;
}

static void test_210_noise_sampled(void) {
  soul_noise_t full, sub, none;
  soul_noise_reset(&full);
  soul_noise_reset(&sub);
  soul_noise_reset(&none);
  uint32_t t = 1000;
  for (int i = 0; i < 160000; i++) {
    t += 650;
    uint16_t adc;
    uint8_t raw;
    bool pressed = false;
    const int phase = i % 20000;
    if (phase >= 10000 && phase < 10040) {
      // a brush (past the idle limit at once) to 21 + i / 20000 and back,
      // no press
      const int top = 21 + i / 20000;
      const int d = phase < 10020 ? 21 + (phase - 10000) * (top - 21) / 19
                                  : 21 + (10039 - phase) * (top - 21) / 19;
      raw = (uint8_t)d;
      adc = (uint16_t)(2000 + d * 8);
    } else if (phase >= 15000 && phase < 15100) {
      // a press
      const int d =
          24 + (phase < 15050 ? (phase - 15000) * 4 : (15099 - phase) * 4);
      raw = (uint8_t)d;
      adc = (uint16_t)(2000 + d * 3);
      pressed = d >= 40;
    } else {
      // idle: 2000 + uniform noise -3..+3, now and then -4 or +4
      const uint32_t r = t210_next();
      int e = (int)(r % 7) - 3;
      if ((r >> 8) % 1000 == 0)
        e = (r >> 20) & 1 ? 4 : -4;
      adc = (uint16_t)(2000 + e);
      raw = (uint8_t)(e > 0 ? e / 2 : 0);
    }
    const bool sample = ((t210_next() >> 7) & 3) == 0;
    soul_noise_feed(&full, adc, raw, pressed, t);
    soul_noise_feed_ex(&sub, adc, raw, pressed, t, sample);
    soul_noise_feed_ex(&none, adc, raw, pressed, t, false);
  }
  CHECK(sub.deep == full.deep && none.deep == full.deep && full.deep == 28,
        "noise sampled: deepest %u %u %u", sub.deep, none.deep, full.deep);
  CHECK(soul_noise_p2p(&sub) == soul_noise_p2p(&full) && soul_noise_p2p(&full) == 8,
        "noise sampled: peak-to-peak %u against %u", soul_noise_p2p(&sub),
        soul_noise_p2p(&full));
  const int sd_full = soul_noise_sd10(&full), sd_sub = soul_noise_sd10(&sub);
  CHECK(sd_sub >= sd_full - 1 && sd_sub <= sd_full + 1 && sd_full >= 19 && sd_full <= 21,
        "noise sampled: sd x10 %d against %d", sd_sub, sd_full);
  CHECK(full.n == 0xFFFF && sub.n > 30000 && sub.n < 40000,
        "noise sampled: readings %u and %u", full.n, sub.n);
  CHECK(none.n == 0 && soul_noise_p2p(&none) == 0 && soul_noise_sd10(&none) == 0,
        "noise sampled: never sampled, nothing measured (%u)", none.n);

  // Slow movements (0.6 mm over 30 ms, like check_208_misclick test 32) at
  // every phase of the 50 ms pending window: the start of a movement (still
  // under the idle limit, readings over 2002) goes in as idle only when it
  // does with every reading sampled, never more often
  soul_noise_reset(&full);
  soul_noise_reset(&sub);
  int full_took = 0, sub_only = 0;
  for (int trial = 0; trial < 300; trial++) {
    const int still = 80 + (int)(t210_next() % 100); // 52-117 ms
    for (int i = 0; i < still + 46 + 46 + 120; i++) {
      t += 650;
      int d = 0;
      if (i >= still && i < still + 46)
        d = (i - still) * 40 / 45;
      else if (i >= still + 46 && i < still + 92)
        d = (still + 91 - i) * 40 / 45;
      const int e = d ? 0 : (int)(t210_next() % 5) - 2;
      const uint16_t adc = (uint16_t)(2000 + d * 3 + e);
      const bool sample = ((t210_next() >> 7) & 3) == 0;
      soul_noise_feed(&full, adc, (uint8_t)d, false, t);
      soul_noise_feed_ex(&sub, adc, (uint8_t)d, false, t, sample);
    }
    const bool f = full.n && full.hi > 2002, g = sub.n && sub.hi > 2002;
    full_took += f;
    sub_only += g && !f;
    if (f || g) {
      soul_noise_reset(&full);
      soul_noise_reset(&sub);
    }
  }
  CHECK(sub_only == 0, "noise sampled: a movement's start counted as idle %d times when it "
        "was not with every reading (every reading: %d of 300)", sub_only, full_took);
}

// 2.10 release-rebound guard: a fast let-go bounces off the top of the
// housing (a half-sine of 0.11-0.30 mm for 1.5-3 ms, then a smaller second
// bounce; research/swarm-2026-12-19/features-new-sim/rebound4.c). With the
// point at 0.1 mm that bounce was a second press. Now: no ghost press, a
// real re-tap 10 ms later fires at 0.1 mm, a first press is not delayed
static double rb_trace(double t_ms, double amp, double per_ms, double v) {
  if (t_ms < 10)
    return 255 * t_ms / 10; // press 10 ms
  if (t_ms < 40)
    return 255; // hold 30 ms (a tap)
  const double rel = 255.0 / v;
  if (t_ms < 40 + rel)
    return 255 - v * (t_ms - 40);
  const double tb = t_ms - 40 - rel; // after the top-out
  if (tb < per_ms)
    return amp * __builtin_sin(3.14159265 * tb / per_ms);
  if (tb < 2 * per_ms)
    return 0;
  if (tb < 3 * per_ms)
    return 0.4 * amp * __builtin_sin(3.14159265 * (tb - 2 * per_ms) / per_ms);
  return 0;
}

static int rb_run(uint8_t flags, uint8_t ap, uint8_t rt, bool cont, double amp,
                  double per_ms, double v, double retap_ms, int *retap_at,
                  int *peak) {
  intent_state_t st;
  memset(&st, 0, sizeof st);
  soul_key_t k = SOUL_KEY_DEFAULT;
  k.flags = flags;
  int presses = 0;
  bool was = false;
  const double top_ms = 40 + 255.0 / v;
  *retap_at = -1;
  *peak = 0;
  for (uint32_t t = 0; t < 120000; t += 645) {
    const double ms = t / 1000.0;
    double x = rb_trace(ms, amp, per_ms, v);
    if (retap_ms > 0 && ms >= top_ms + retap_ms)
      x = (ms - top_ms - retap_ms) * 6.4; // a re-tap, 0.1 mm/ms
    if (x > 255)
      x = 255;
    const uint8_t d = (uint8_t)(x < 0 ? 0 : x + 0.5);
    if (ms > top_ms && (retap_ms <= 0 || ms < top_ms + retap_ms) && d > *peak)
      *peak = d;
    const bool p = intent_step_cfm(&st, &k, ap, rt, rt, cont, d, d, t + 1000,
                                   false, INTENT_CONFIRM_US);
    if (p && !was) {
      presses++;
      if (presses == 2)
        *retap_at = d;
    }
    was = p;
  }
  return presses;
}

static void test_210_rebound(void) {
  CHECK(SOUL_REBOUND_POINT == 20, "rebound: past 0.3 mm = 20 units (%d)", SOUL_REBOUND_POINT);
  // soul_rebound_need itself: the time counts from the lowest point
  soul_rebound_t r = {0};
  CHECK(soul_rebound_need(&r, 30, 0) == 0, "rebound: not armed, no limit");
  soul_rebound_arm(&r, 5, 1000);
  CHECK(soul_rebound_need(&r, 3, 2000) == SOUL_REBOUND_POINT, "rebound: armed");
  CHECK(soul_rebound_need(&r, 10, 9500) == SOUL_REBOUND_POINT, "rebound: 7.5 ms after the low point");
  CHECK(soul_rebound_need(&r, 10, 10000) == 0 && !r.armed, "rebound: 8 ms after the low point, over");
  CHECK(soul_rebound_need(&r, 0, 10100) == 0, "rebound: stays off");

  const uint8_t AP = 6; // 0.1 mm
  const struct { uint8_t flags, rt; bool cont; const char *name; } modes[] = {
      {SOUL_KEY_INTENT, 6, true, "Intent + RT 0.1 Continuous"},
      {SOUL_KEY_INTENT, 6, false, "Intent + RT 0.1"},
      {SOUL_KEY_INTENT | SOUL_KEY_ULTRA, 6, true, "Ultra Click + RT Continuous"},
      {SOUL_KEY_INTENT, 0, true, "Intent, no RT"},
  };
  const double amps[] = {7, 9, 12, 16, 19}; // 0.11 0.14 0.19 0.25 0.30 mm
  const double pers[] = {1.5, 3.0};
  const double vs[] = {0.25 * 64, 0.6 * 64};
  int ghosts = 0, crossed = 0, runs = 0;
  for (unsigned m = 0; m < sizeof modes / sizeof modes[0]; m++)
    for (unsigned a = 0; a < 5; a++)
      for (unsigned p = 0; p < 2; p++)
        for (unsigned v = 0; v < 2; v++) {
          int at, peak;
          const int n = rb_run(modes[m].flags, AP, modes[m].rt, modes[m].cont,
                               amps[a], pers[p], vs[v], 0, &at, &peak);
          runs++;
          crossed += peak >= AP;
          if (n != 1) {
            ghosts++;
            printf("  rebound ghost: %s, %.2f mm for %.1f ms, release %.2f mm/ms: %d presses\n",
                   modes[m].name, amps[a] / 64, pers[p], vs[v] / 64, n);
          }
        }
  CHECK(ghosts == 0, "rebound: %d of %d bounces after a fast release pressed again", ghosts, runs);
  CHECK(crossed == runs, "rebound: every bounce went past the 0.1 mm point (%d of %d)", crossed, runs);
  // A real re-tap 10 ms after the top-out (after the same bounce) fires at
  // the point as before; one 4 ms after waits for 0.3 mm
  for (unsigned m = 0; m < sizeof modes / sizeof modes[0]; m++) {
    int at, peak;
    int n = rb_run(modes[m].flags, AP, modes[m].rt, modes[m].cont, 16, 1.5, 0.6 * 64, 10, &at, &peak);
    CHECK(n == 2 && at >= AP && at < AP + 5, "rebound: %s re-tap 10 ms later fired at %d (%d presses)",
          modes[m].name, at, n);
    n = rb_run(modes[m].flags, AP, modes[m].rt, modes[m].cont, 0, 1.5, 0.6 * 64, 4, &at, &peak);
    CHECK(n == 2 && at >= SOUL_REBOUND_POINT, "rebound: %s re-tap 4 ms later waits for 0.3 mm (at %d)",
          modes[m].name, at);
  }
  // A first press is never delayed: 0.1 mm fires at 0.1 mm
  sim_t s;
  sim_init(&s, AP);
  s.rt_down = s.rt_up = 6;
  sim_move(&s, 100, 20);
  CHECK(s.fired_at >= AP && s.fired_at <= AP + 2, "rebound: first press at %d", s.fired_at);
  // A Rapid Trigger re-press from mid-travel is not delayed: let go at 0.6
  // mm, pressed again 2 ms later
  sim_init(&s, AP);
  s.rt_down = s.rt_up = 6;
  sim_move(&s, 100, 10);
  sim_move(&s, 40, 2);
  CHECK(!s.st.pressed, "rebound: RT let go mid-travel");
  s.fired_at = -1;
  sim_move(&s, 60, 2);
  CHECK(s.st.pressed, "rebound: RT re-press from mid-travel not held back");
}

// 2.10 Rapid Trigger noise guard: a key let go by Rapid Trigger and then
// held mid-travel (0.3 mm) with the sensor's noise and a small finger
// tremor. Each noise wobble of more than RT 4 re-pressed it and the next let
// it go (a fresh press each time, so the hold guard never starts). With a
// guard of 5 ADC counts: no flips (sensors-sim/rt.c: 23/min, 573/min with
// a 0.01 mm tremor; 0 with 5-6 counts)
static uint64_t rtg_s = 88172645463325252ULL;
static double rtg_gauss(void) {
  double u, v;
  rtg_s ^= rtg_s << 13; rtg_s ^= rtg_s >> 7; rtg_s ^= rtg_s << 17;
  u = (double)(rtg_s >> 11) * (1.0 / 9007199254740992.0);
  rtg_s ^= rtg_s << 13; rtg_s ^= rtg_s >> 7; rtg_s ^= rtg_s << 17;
  v = (double)(rtg_s >> 11) * (1.0 / 9007199254740992.0);
  if (u < 1e-300)
    u = 1e-300;
  return __builtin_sqrt(-2 * __builtin_log(u)) * __builtin_cos(6.283185307 * v);
}

static int rtg_run(uint8_t guard, double tremor_counts, double secs, double sigma) {
  intent_state_t st;
  memset(&st, 0, sizeof st);
  soul_key_t k = SOUL_KEY_DEFAULT;
  rtg_s = 88172645463325252ULL; // the same noise with and without the guard
  // About 1.3 units per count near the top (span 740), rest at 2000; held
  // at 0.3 mm (15 counts)
  const double rest = 2000, hold = 15;
  double acc = rest;
  int flips = 0;
  bool was = false;
  uint32_t t = 1000;
  const int n = (int)(secs * 1550);
  for (int i = 0; i < n + 200; i++) {
    t += 645;
    double pos;
    if (i < 20)
      pos = 25.0 * i / 20; // press to 25
    else if (i < 100)
      pos = 25;
    else if (i < 110)
      pos = 25 - (25 - hold) * (i - 100) / 10.0; // let go by Rapid Trigger
    else
      pos = hold + tremor_counts * __builtin_sin(6.283185307 * 9.0 * i / 1550);
    double raw = 0;
    for (int j = 0; j < 3; j++)
      raw += (double)(long)(rest + pos + sigma * rtg_gauss() + 0.5);
    raw = (double)(long)(raw / 3 + 0.5);
    acc += (raw - acc) / 2;
    const uint16_t f = (uint16_t)(acc + 0.5);
    const uint8_t d = (uint8_t)(f > rest ? (f - rest) * 13 / 10 : 0);
    st.adc = f;
    st.rt_guard = guard;
    const bool p = intent_step_cfm(&st, &k, 6, 4, 4, false, d, d, t, false, INTENT_CONFIRM_US);
    if (i >= 200 && p != was)
      flips++;
    was = p;
  }
  return flips;
}

static void test_210_rt_guard(void) {
  // A quiet key (1.2 counts per sample, as the MAD60 measured) and a noisy
  // one (2.0), with and without a 0.01 mm finger tremor (0.5 counts, 9 Hz).
  // The guard the firmware uses: 5 counts, or twice the key's gate (5.5
  // sigma of the filtered reading) when that is more: 8 on the noisy key
  const int q0 = rtg_run(0, 0, 60, 1.2), q5 = rtg_run(5, 0, 60, 1.2);
  const int qt0 = rtg_run(0, 0.5, 60, 1.2), qt5 = rtg_run(5, 0.5, 60, 1.2);
  const int n0 = rtg_run(0, 0, 60, 2.0), n8 = rtg_run(8, 0, 60, 2.0);
  const int nt0 = rtg_run(0, 0.5, 60, 2.0), nt8 = rtg_run(8, 0.5, 60, 2.0);
  const int big0 = rtg_run(0, 1.0, 60, 1.2), big5 = rtg_run(5, 1.0, 60, 1.2);
  printf("2.10 RT guard: let go to 0.3 mm and held there, RT 4 (0.06 mm), flips per minute without -> with "
         "the guard: quiet key %d -> %d, + 0.01 mm tremor %d -> %d; noisy key %d -> %d, + tremor %d -> %d; "
         "quiet key + 0.02 mm tremor %d -> %d\n", q0, q5, qt0, qt5, n0, n8, nt0, nt8, big0, big5);
  CHECK(n0 + nt0 > 20, "RT guard: without it noise and tremor flip the noisy key (%d %d)", n0, nt0);
  CHECK(q5 + qt5 + n8 + nt8 == 0, "RT guard: no flips with it (%d %d %d %d)", q5, qt5, n8, nt8);
  CHECK(big5 * 5 <= big0, "RT guard: a 0.02 mm tremor mostly stopped (%d -> %d)", big0, big5);
  // A real lift and re-press still work with the guard: RT 4 near the top
  // is 4 counts, so the guard (5) decides; deeper a count is less than a
  // unit and Rapid Trigger decides as before
  intent_state_t st;
  memset(&st, 0, sizeof st);
  soul_key_t k = SOUL_KEY_DEFAULT;
  uint32_t t = 1000;
  int letgo = -1, repress = -1;
  bool was = false;
  for (int i = 0; i <= 80; i++) { // down to 40, up to 20, down to 40
    const int d = i <= 40 ? i : i <= 60 ? 80 - i : i - 40;
    t += 645;
    st.adc = (uint16_t)(2000 + d);
    st.rt_guard = 5;
    const bool p = intent_step_cfm(&st, &k, 6, 4, 4, false, (uint8_t)d, (uint8_t)d, t, false,
                                   INTENT_CONFIRM_US);
    if (was && !p && letgo < 0)
      letgo = d;
    if (!was && p && i > 40 && repress < 0)
      repress = d;
    was = p;
  }
  CHECK(letgo == 35 && repress == 25, "RT guard: let-go at %d (40 - 5), re-press at %d (20 + 5)",
        letgo, repress);
}

//--------------------------------------------------------------------+
// Echo Guard (2.11)
//--------------------------------------------------------------------+

// Q W E / A S D, Tab 1.5 and Caps 1.75 wide
enum { EQ, EW, EE, EA, ES, ED, E_N };
static const uint8_t e_x4[E_N] = {6, 10, 14, 7, 11, 15};
static const uint8_t e_w4[E_N] = {4, 4, 4, 4, 4, 4};
static const uint8_t e_row[E_N] = {1, 1, 1, 2, 2, 2};
static bool e_pair(uint8_t a, uint8_t b) {
  return (a == EA && b == ED) || (a == ED && b == EA) ||
         (a == EW && b == ES) || (a == ES && b == EW);
}
static bool e_has(const soul_nb_t *nb, uint32_t a, uint32_t b) {
  for (uint32_t j = 0; j < SOUL_NB_MAX; j++)
    if (nb[a][j] == b)
      return true;
  return false;
}

typedef struct {
  soul_nb_t nb[E_N];
  soul_shadow_t sh;
  soul_echo_t echo;
  intent_state_t st[E_N];
  bool on, prev[E_N];
  uint32_t now;
  int fired_at[E_N]; // step of the first press (-1 = none)
  bool by_intent[E_N];
} echo_rig_t;

static void echo_rig_init(echo_rig_t *r, bool on) {
  memset(r, 0, sizeof(*r));
  soul_nb_build_reach(r->nb, E_N, e_x4, e_w4, e_row, 1, SOUL_ECHO_REACH);
  r->on = on;
  r->now = 1000000u;
  for (int k = 0; k < E_N; k++)
    r->fired_at[k] = -1;
}

// One scan (645 us) with the keys at travel d[]: a Lowest-point-like key
// (Ultra point 0.10 mm, speed limit 6 units/ms, firm point 0.6 mm)
static void echo_rig_step(echo_rig_t *r, const uint8_t *d, int step) {
  r->now += 645;
  soul_key_t k = SOUL_KEY_DEFAULT;
  k.flags = SOUL_KEY_INTENT | SOUL_KEY_ULTRA;
  k.it_speed = 6;
  const uint8_t firm = 38;
  soul_shadow_begin(&r->sh, NULL, E_N, NULL, r->now);
  for (uint32_t i = 0; i < E_N; i++) {
    r->st[i].echo_min =
        r->on ? soul_echo_need(&r->echo, &r->sh, r->nb, E_N, e_pair, i, firm,
                               r->st[i].pressed, r->now)
              : 0;
    const bool p = intent_step_cfm(&r->st[i], &k, firm, 0, 0, true, d[i], d[i],
                                   r->now, false, INTENT_CONFIRM_US);
    soul_shadow_note(&r->sh, i, d[i], r->st[i].speed.last);
    soul_echo_note(&r->echo, i, d[i], r->st[i].speed.last, r->now);
    soul_echo_after(&r->echo, i, p && !r->prev[i], r->st[i].echo_min > 0,
                    r->st[i].echo_held, d[i], r->now);
    if (p && !r->prev[i] && r->fired_at[i] < 0) {
      r->fired_at[i] = step;
      r->by_intent[i] = r->st[i].by_intent;
    }
    r->prev[i] = p;
  }
}

// W struck hard (to 220 in 12 ms, held), and a second key `k` follows it
// from `lag` steps later: to `depth` over `steps` steps, held there for
// `hold` steps, then (an echo dying away) back to 3/5 of it, or with go_on
// on down to 200 (a slow press)
static void echo_play(echo_rig_t *r, uint32_t k, int lag, int depth, int steps,
                      int hold, bool go_on) {
  for (int s = 0; s < 400; s++) {
    uint8_t d[E_N] = {0};
    const int w = s < 19 ? s * 220 / 19 : 220;
    d[EW] = (uint8_t)w;
    const int t = s - lag;
    int v = 0;
    if (t > 0)
      v = t < steps ? depth * t / steps : depth;
    if (t >= steps + hold)
      v = !go_on ? depth * 3 / 5
          : depth + (t - steps - hold) * 4 > 200
              ? 200
              : depth + (t - steps - hold) * 4;
    d[k] = (uint8_t)v;
    echo_rig_step(r, d, s);
  }
}

// Proof Recorder (2.11): the trial rule
static void test_211_trial(void) {
  intent_state_t st = {0};
  CHECK(!soul_trial_ok(&st, 100, 116, 26), "not pressed: nothing to judge");
  st.pressed = true;
  st.by_intent = false;
  CHECK(soul_trial_ok(&st, 5, 116, 26), "a firm fire is never refused");
  st.by_intent = true;
  st.run = INTENT_RUN;
  CHECK(!soul_trial_ok(&st, 20, 116, 26), "early fire at 20 units: refused by a 26 floor");
  CHECK(soul_trial_ok(&st, 26, 116, 26), "still fast at the floor: accepted");
  CHECK(soul_trial_ok(&st, 20, 116, 0), "floor 0: the trial is off");
  st.run = 0;
  CHECK(!soul_trial_ok(&st, 40, 116, 26), "at the floor but slow: not yet");
  CHECK(soul_trial_ok(&st, 116, 116, 26), "at the firm point: accepted");
  CHECK(soul_trial_ok(&st, 30, 20, 26), "firm point under the floor: accepted there");
  CHECK(soul_floor_point(8, 116, 26) == 26, "floor point raises a shallow point");
  CHECK(soul_floor_point(40, 116, 26) == 40, "floor point leaves a deeper point");
  CHECK(soul_floor_point(8, 20, 26) == 20, "floor point never past the firm point");
  CHECK(soul_floor_point(8, 116, 0) == 8, "floor 0 changes nothing");
}

static void test_211_echo(void) {
  echo_rig_t r;
  echo_rig_init(&r, true);
  // The wider table: W's finger neighbours A and D, never A-E
  CHECK(e_has(r.nb, EW, EA) && e_has(r.nb, EW, ED), "W-A and W-D in reach");
  CHECK(e_has(r.nb, ED, EW), "both ways");
  CHECK(!e_has(r.nb, EA, ED) && !e_has(r.nb, EA, EE), "A-D, A-E too far");
  {
    soul_nb_t cap[E_N];
    soul_nb_build(cap, E_N, e_x4, e_w4, e_row, 1);
    CHECK(!e_has(cap, EW, ED), "the shadow's own table is unchanged (no W-D)");
  }

  // An echo: A follows W 5 steps (3 ms) later to 50 units (0.78 mm), slowly
  // (over 24 steps = 15 ms, 3.2 units/ms), then sinks back to 30 and stays
  echo_rig_t off;
  echo_rig_init(&off, false);
  echo_play(&off, EA, 5, 50, 24, 20, false);
  CHECK(off.fired_at[EA] >= 0, "without Echo Guard the echo on A fires");
  echo_rig_init(&r, true);
  echo_play(&r, EA, 5, 50, 24, 20, false);
  CHECK(r.fired_at[EA] < 0, "Echo Guard holds the echo on A (fired at step %d)",
        r.fired_at[EA]);
  CHECK(r.fired_at[EW] == off.fired_at[EW] && r.by_intent[EW],
        "W's own press is untouched (step %d vs %d)", r.fired_at[EW],
        off.fired_at[EW]);
  CHECK(r.echo.caught == 1, "one stroke caught (%u)", r.echo.caught);

  // The same on D (index finger: not touching W's cap, in the wider table)
  echo_rig_init(&r, true);
  echo_play(&r, ED, 5, 50, 24, 20, false);
  CHECK(r.fired_at[ED] < 0, "the echo on D is held too");

  // A real press of A during W's strike: fast (to 200 in 10 steps) fires
  // early, as soon as without Echo Guard
  echo_rig_init(&off, false);
  echo_play(&off, EA, 4, 200, 10, 0, false);
  echo_rig_init(&r, true);
  echo_play(&r, EA, 4, 200, 10, 0, false);
  CHECK(r.fired_at[EA] >= 0 && r.fired_at[EA] == off.fired_at[EA],
        "a fast press next to a strike fires no later (%d vs %d)",
        r.fired_at[EA], off.fired_at[EA]);

  // A slow press that goes on down fires at the echo depth at the latest
  echo_rig_init(&r, true);
  echo_play(&r, EA, 5, 50, 24, 0, true);
  CHECK(r.fired_at[EA] >= 0, "a slow press that goes on down still fires");
  CHECK(r.echo.passed == 1, "counted as pressed through (%u)", r.echo.passed);

  // Once W has stopped for longer than SOUL_ECHO_LAG_US, a slow press on A
  // fires at its firm point as usual
  echo_rig_init(&off, false);
  echo_play(&off, EA, 70, 50, 24, 40, false);
  echo_rig_init(&r, true);
  echo_play(&r, EA, 70, 50, 24, 40, false);
  CHECK(r.fired_at[EA] >= 0 && r.fired_at[EA] == off.fired_at[EA],
        "after W stopped, A is free again (%d vs %d)", r.fired_at[EA],
        off.fired_at[EA]);

  // Never between a pair (A struck, D follows: a counter-strafe)
  echo_rig_init(&r, true);
  for (int s = 0; s < 200; s++) {
    uint8_t d[E_N] = {0};
    d[EA] = (uint8_t)(s < 19 ? s * 220 / 19 : 220);
    d[ED] = (uint8_t)(s > 5 ? (s - 5 < 24 ? 50 * (s - 5) / 24 : 50) : 0);
    echo_rig_step(&r, d, s);
  }
  CHECK(r.fired_at[ED] >= 0, "a pair key is never held (A then D)");

  // A held back stroke counts as held back for Lowest point mode, and the
  // missed-it key makes the key looser; the misclick key on a key that fired
  // with an echo fresh makes it stricter, within the bounds
  echo_rig_init(&r, true);
  {
    bool seen_held = false;
    for (int s = 0; s < 400; s++) {
      uint8_t d[E_N] = {0};
      d[EW] = (uint8_t)(s < 19 ? s * 220 / 19 : 220);
      const int t = s - 5;
      d[EA] = (uint8_t)(t > 0 && t < 24 ? 50 * t / 24 : t >= 24 && t < 40 ? 50 : 0);
      echo_rig_step(&r, d, s);
      seen_held |= r.st[EA].echo_held && r.st[EA].held_back;
    }
    CHECK(seen_held, "echo_held also sets held_back");
  }
  CHECK(soul_echo_depth(&r.echo, EA) == SOUL_ECHO_DEPTH, "default depth");
  CHECK(soul_echo_missed(&r.echo, EA) &&
            soul_echo_depth(&r.echo, EA) == SOUL_ECHO_DEPTH - SOUL_ECHO_STEP,
        "missed-it: a step looser");
  CHECK(!soul_echo_missed(&r.echo, EA), "missed-it marks once");
  CHECK(!soul_echo_misclick(&r.echo, EW), "misclick: W fired with no echo");
  // A slow press through the echo depth (fired with the echo fresh)
  echo_rig_init(&r, true);
  echo_play(&r, EA, 5, 50, 24, 0, true);
  CHECK(soul_echo_misclick(&r.echo, EA) &&
            soul_echo_depth(&r.echo, EA) == SOUL_ECHO_DEPTH + SOUL_ECHO_STEP,
        "misclick on a key that fired with an echo: a step stricter");
  for (int i = 0; i < 20; i++) {
    SOUL_ECHO_BIT(r.echo.echoed, EA) ? (void)0
                                      : (void)(r.echo.echoed[EA / 8] |= (uint8_t)(1u << (EA % 8)));
    soul_echo_misclick(&r.echo, EA);
  }
  CHECK(soul_echo_depth(&r.echo, EA) == SOUL_ECHO_DEPTH_MAX, "capped (%u)",
        soul_echo_depth(&r.echo, EA));
  for (int i = 0; i < 40; i++) {
    r.echo.retry[EA / 8] |= (uint8_t)(1u << (EA % 8));
    soul_echo_missed(&r.echo, EA);
  }
  CHECK(soul_echo_depth(&r.echo, EA) == SOUL_ECHO_DEPTH_MIN, "floored (%u)",
        soul_echo_depth(&r.echo, EA));

  // A strike is only fresh for its window, also across the 16-bit tick wrap
  echo_rig_init(&r, true);
  r.now = 0xFFFFF000u; // 4 ms before the 32-bit clock wraps
  echo_play(&r, EA, 5, 50, 24, 20, false);
  CHECK(r.fired_at[EA] < 0, "held across the clock wrap");
  for (int s = 0; s < 200; s++) {
    uint8_t d[E_N] = {0};
    d[EW] = 220;
    echo_rig_step(&r, d, 1000 + s);
  }
  CHECK(!SOUL_ECHO_BIT(r.echo.fresh, EW), "W's strike is stale after 130 ms");
}

// 2.17.8 (round 3 #2): an Intent Trigger key without Rapid Trigger, held
// (past SOUL_HOLD_US), then let go slowly to a rest just over half the intent
// point stayed pressed for ever: the hold guard wants a quick let-go, and the
// clean release is only at point / 2. Sitting still under the intent point
// is a let-go.
static void test_2178_slow_letgo_releases(void) {
  for (int rest = 3; rest <= 7; rest++) {
    sim_t s;
    sim_init(&s, 73);
    s.k.it_point = 8; // floor 4
    s.k.top_dz = 0;
    sim_move(&s, 80, 10); // fast press: fires at the intent point
    CHECK(s.st.pressed && s.st.by_intent, "2.17.8 rest %d: fast press fired", rest);
    sim_move(&s, 80, 200); // a hold
    CHECK(s.st.pressed, "2.17.8 rest %d: held", rest);
    sim_move(&s, rest, 80 - rest); // let go slowly, 1 unit/ms
    sim_move(&s, rest, 300);       // and the key rests there
    CHECK(!s.st.pressed, "2.17.8 rest %d: slow let-go to rest released", rest);
    sim_move(&s, rest, 300);
    CHECK(s.st.phase == INTENT_IDLE, "2.17.8 rest %d: back to idle (%d)", rest,
          s.st.phase);
    s.fired_at = -1;
    sim_move(&s, 80, 10); // the next fast press fires again, early
    CHECK(s.st.pressed && s.fired_at >= 0 && s.fired_at < 30,
          "2.17.8 rest %d: next fast press fired at %d", rest, s.fired_at);
  }
  // A real hold, however long and however slowly the finger floats up, is
  // not a rest while it is over the intent point
  sim_t s;
  sim_init(&s, 73);
  s.k.it_point = 8;
  sim_move(&s, 80, 10);
  sim_move(&s, 80, 1000);
  sim_move(&s, 20, 600); // floats up slowly to 20
  sim_move(&s, 20, 1000);
  CHECK(s.st.pressed, "2.17.8: a hold over the intent point stays down");
  // A slow press at the firm point, held, let go slowly to rest: released
  sim_init(&s, 73);
  s.k.it_point = 8;
  sim_move(&s, 90, 800);
  CHECK(s.st.pressed && !s.st.by_intent, "2.17.8: slow press at the firm point");
  sim_move(&s, 90, 200);
  sim_move(&s, 6, 84);
  sim_move(&s, 6, 300);
  CHECK(!s.st.pressed, "2.17.8: firm press, slow let-go to rest released");
  // A firm point under the intent point: a still key over the firm point is
  // a hold (no release and press again)
  sim_init(&s, 5);
  s.k.it_point = 8;
  sim_move(&s, 7, 400);
  CHECK(s.st.pressed && !s.st.by_intent, "2.17.8: firm 5 pressed slowly");
  int changes = 0;
  for (int i = 0; i < 1000; i++) {
    const bool was = s.st.pressed;
    sim_move(&s, 7, 1);
    changes += was != s.st.pressed;
  }
  CHECK(s.st.pressed && changes == 0, "2.17.8: still over a shallow firm point holds (%d changes)",
        changes);
  // With Rapid Trigger the rule is Rapid Trigger's own (unchanged)
  sim_init(&s, 73);
  s.k.it_point = 8;
  s.rt_down = s.rt_up = 10;
  s.cont = false;
  sim_move(&s, 80, 10);
  sim_move(&s, 80, 200);
  sim_move(&s, 5, 75);
  CHECK(!s.st.pressed && s.st.phase == INTENT_IDLE, "2.17.8: Rapid Trigger let-go unchanged (%d)",
        s.st.phase);
}

// 2.17.8 (round 3 #4): a Rapid Trigger re-press after an Intent fire is not
// an Intent fire: Key Print must not count it (it pushed the suggestion
// towards stricter Intent settings) and the Proof Recorder must not judge
// it. The press still keeps `by_intent` (the reset point): without
// Continuous, a re-pressed key held at 45 must stay down.
static key_print_t kp_rp;
static void test_2178_repress_not_intent_fire(void) {
  for (int cont = 0; cont <= 1; cont++) {
    kp_init(&kp_rp);
    kp_start(&kp_rp, 0);
    sim_t s;
    sim_init(&s, 73);
    s.k.it_point = 8;
    s.rt_down = s.rt_up = 10;
    s.cont = cont;
    int presses = 0;
    bool judged_refused = false;
    // fast press to 60, lift to 40, push back to 55, hold at 45, lift, push
    static const int path[][2] = {{60, 10}, {40, 10}, {55, 10}, {45, 10},
                                  {45, 300}, {30, 10}, {50, 10}, {50, 200}};
    for (unsigned p = 0; p < sizeof(path) / sizeof(path[0]); p++) {
      const int from = s.d, to = path[p][0];
      const int steps = path[p][1] * 1000 / (int)DT;
      for (int i = 1; i <= steps; i++) {
        const bool was = s.st.pressed;
        s.t += DT;
        s.d = (uint8_t)(from + (to - from) * i / steps);
        const bool now = intent_step_rt(&s.st, &s.k, s.ap, s.rt_down, s.rt_up,
                                        s.cont, s.d, s.d, s.t, false);
        if (now != was) {
          // As matrix.c feeds Key Print
          kp_logical(&kp_rp, 0, now, soul_early_fire(&s.st), s.t);
          presses += now;
        }
        if (now && was != now && presses > 1 &&
            !soul_trial_ok(&s.st, s.d, 116, SOUL_TRIAL_FLOOR))
          judged_refused = true;
      }
    }
    kp_summary_t sum;
    kp_summary(&kp_rp, 0, &sum);
    CHECK(presses == 3, "2.17.8 cont %d: an Intent fire and two re-presses (%d)", cont,
          presses);
    CHECK(s.st.pressed && s.st.by_intent && !soul_early_fire(&s.st),
          "2.17.8 cont %d: re-pressed and held, by_intent kept, not an early fire", cont);
    CHECK(sum.intent_fires == 1, "2.17.8 cont %d: Key Print counted %u Intent fires", cont,
          sum.intent_fires);
    CHECK(!judged_refused, "2.17.8 cont %d: the trial refused a re-press", cont);
    // The next stroke's first press is an early fire again
    sim_move(&s, 0, 20);
    CHECK(s.st.phase == INTENT_IDLE, "2.17.8 cont %d: idle", cont);
    sim_move(&s, 60, 10);
    CHECK(s.st.pressed && soul_early_fire(&s.st), "2.17.8 cont %d: next stroke fires early",
          cont);
  }
  CHECK(sizeof(intent_state_t) == 88, "intent_state_t is %zu bytes (88)",
        sizeof(intent_state_t));
}

// r6 (B1 #1): a firm point (the actuation point) shallower than the intent
// point. The two are separate settings. The firm point pressed the key, but
// Rapid Trigger let it go under the intent point and the clean release was
// half the intent point: one slow press typed 4 to 9 times, a finger held
// still after a let-go pressed again every 100 ms, and without Rapid Trigger
// a resting finger typed the key 120 times a second. Every combination of
// Rapid Trigger off / on, Continuous on / off, Intent Trigger / Ultra Click.
typedef struct {
  intent_state_t st;
  soul_key_t k;
  uint8_t ap, rt_down, rt_up;
  bool cont;
  uint32_t t, dt;
  int d, presses;
  bool down;
} r6_key_t;

static void r6_step(r6_key_t *r, int d) {
  r->t += r->dt;
  r->d = d < 0 ? 0 : d > 255 ? 255 : d;
  const bool p = intent_step_rt(&r->st, &r->k, r->ap, r->rt_down, r->rt_up,
                                r->cont, (uint8_t)r->d, (uint8_t)r->d, r->t,
                                false);
  r->presses += p && !r->down;
  r->down = p;
}
// Move to `to` at `us_per_unit`, then stay there `hold_ms`
static void r6_move(r6_key_t *r, int to, uint32_t us_per_unit,
                    uint32_t hold_ms) {
  uint32_t acc = 0;
  while (r->d != to) {
    acc += r->dt;
    int d = r->d;
    while (acc >= us_per_unit && d != to) {
      d += to > d ? 1 : -1;
      acc -= us_per_unit;
    }
    r6_step(r, d);
  }
  for (uint32_t i = 0; i < hold_ms * 1000 / r->dt; i++)
    r6_step(r, to);
}
static void r6_init(r6_key_t *r, uint8_t ap, uint8_t point, bool ultra,
                    uint8_t rt_down, uint8_t rt_up, bool cont, uint32_t dt) {
  memset(r, 0, sizeof(*r));
  soul_key_t k = SOUL_KEY_DEFAULT;
  r->k = k;
  r->k.flags = ultra ? SOUL_KEY_ULTRA : SOUL_KEY_INTENT;
  r->k.it_point = point;
  r->ap = ap;
  r->rt_down = rt_down;
  r->rt_up = rt_up;
  r->cont = cont;
  r->t = 1000000;
  r->dt = dt;
}

static void test_r6_firm_under_intent_point(void) {
  // The audit's cases first (actuation 15 = 0.23 mm, intent point 36)
  r6_key_t r;
  r6_init(&r, 15, 36, false, 11, 11, true, 250);
  r6_move(&r, 120, 2000, 300);
  CHECK(r.presses == 1 && r.down, "r6: one slow press, firm 15 < intent 36, RT 11: %d presses",
        r.presses);
  r6_init(&r, 4, 8, true, 11, 11, true, 250);
  r6_move(&r, 120, 2000, 300);
  CHECK(r.presses == 1 && r.down, "r6: Ultra Click, firm 4, RT 11: %d presses", r.presses);
  r6_init(&r, 15, 36, false, 11, 11, true, 250);
  r6_move(&r, 120, 100, 200);
  r6_move(&r, 25, 100, 0); // Rapid Trigger lets go, the finger stays at 25
  CHECK(!r.down, "r6: let go by Rapid Trigger");
  r.presses = 0;
  r6_move(&r, 25, 100, 500);
  CHECK(r.presses == 0 && !r.down, "r6: finger still after a let-go: %d presses", r.presses);
  r6_init(&r, 10, 36, false, 0, 0, true, 250);
  r6_move(&r, 15, 2000, 0);
  r.presses = 0;
  r6_move(&r, 15, 2000, 1000);
  CHECK(r.presses == 0, "r6: no RT, firm 10, finger still at 15: %d presses a second",
        r.presses);
  r6_init(&r, 4, 8, false, 0, 0, true, 250); // the default intent point
  r6_move(&r, 4, 2000, 0);
  r.presses = 0;
  r6_move(&r, 4, 2000, 1000);
  CHECK(r.presses == 0, "r6: no RT, firm 4 (minimum), intent point 8 (default), resting at 4: "
        "%d presses a second", r.presses);

  // Every combination
  static const uint8_t firms[] = {4, 6, 10, 15, 20, 30, 50};
  static const uint8_t points[] = {8, 20, 36, 60, 80, 0 /* Ultra Click */};
  static const uint8_t rts[][2] = {{0, 0}, {4, 4}, {11, 11}, {5, 20}, {20, 5}};
  static const uint32_t dts[] = {125, 500, 1000};
  int combos = 0, bad = 0;
  for (unsigned fi = 0; fi < sizeof(firms); fi++)
    for (unsigned pi = 0; pi < sizeof(points); pi++)
      for (unsigned ri = 0; ri < sizeof(rts) / sizeof(rts[0]); ri++)
        for (int cont = 0; cont <= 1; cont++)
          for (unsigned ti = 0; ti < sizeof(dts) / sizeof(dts[0]); ti++) {
            const bool ultra = !points[pi];
            r6_init(&r, firms[fi], points[pi], ultra, rts[ri][0], rts[ri][1],
                    cont, dts[ti]);
            const uint8_t a = firms[fi], p = soul_intent_point(&r.k);
            if (a > p)
              continue;
            combos++;
            char what[96];
            snprintf(what, sizeof(what), "firm %u point %u%s RT %u/%u cont %d scan %u us",
                     a, p, ultra ? " (Ultra)" : "", rts[ri][0], rts[ri][1], cont,
                     (unsigned)dts[ti]);
            const int fails_before = failed;
            // 1. One slow press, held: one press
            r6_move(&r, 120, 2000, 300);
            CHECK(r.presses == 1 && r.down, "r6 %s: slow press typed %d times", what, r.presses);
            // 2. Let go slowly to a hover at several depths, the finger still
            // for a second: no new press
            static const int hovers[] = {-3, -1, 0, 1, 3, 9, 30};
            for (unsigned hi = 0; hi < sizeof(hovers) / sizeof(hovers[0]); hi++) {
              const int at = (hovers[hi] == 30 ? (a + p) / 2 : a + hovers[hi]);
              if (at < 0 || at > 100)
                continue;
              r6_move(&r, 120, 2000, 100);
              const int before = r.presses;
              r6_move(&r, at, 2000, 1000);
              CHECK(r.presses == before,
                    "r6 %s: finger let go slowly to %d and still: %d new presses", what, at,
                    r.presses - before);
            }
            // 3. A finger resting on the firm point with a 1-unit flicker
            r6_move(&r, 0, 1000, 300);
            r.presses = 0;
            r6_move(&r, a, 2000, 0);
            for (int i = 0; i < 4000; i++)
              r6_step(&r, a - ((r.t / 1000) & 1));
            CHECK(r.presses <= 1, "r6 %s: resting on the firm point (1-unit flicker): %d presses",
                  what, r.presses);
            // 4. Still a key: a full let-go and a new press type once each
            r6_move(&r, 0, 1000, 300);
            CHECK(!r.down, "r6 %s: let go at the top", what);
            r.presses = 0;
            r6_move(&r, 120, 500, 100);
            CHECK(r.presses == 1 && r.down, "r6 %s: next press %d", what, r.presses);
            // 5. Rapid Trigger still re-presses after a real lift
            if (rts[ri][0]) {
              // (a lift past the hold guard's 0.25 mm: the key was held)
              r6_move(&r, 120 - (rts[ri][1] + 3 > 25 ? rts[ri][1] + 3 : 25), 100, 20);
              CHECK(!r.down, "r6 %s: Rapid Trigger let go", what);
              r6_move(&r, 120, 100, 20);
              CHECK(r.presses == 2 && r.down, "r6 %s: Rapid Trigger re-press (%d)", what,
                    r.presses);
            }
            bad += failed != fails_before;
          }
  printf("r6 firm point at or under the intent point: %d combinations (RT off / on, Continuous, "
         "Ultra Click, scan 125-1000 us), one press each, no press from a still or resting "
         "finger: %d wrong\n", combos, bad);
}

// r6 (B1 #2): after a Rapid Trigger let-go, a finger kept part way down for
// over 250 ms became the key's rest level, and its movement there was learned
// as sensor wobble (a key with no noise at all: wobble 18, Auto optimise then
// asked for actuation 51 and intent point 24)
static key_print_t kp_hover;
static void test_r6_kp_hover(void) {
  kp_init(&kp_hover);
  uint32_t t = 1000000;
  kp_start(&kp_hover, t);
  bool w = false;
#define HOVER_FEED(d_, down_)                                                  \
  do {                                                                         \
    t += 500;                                                                  \
    kp_feed(&kp_hover, 0, (uint8_t)(d_), t);                                   \
    if ((down_) != w) {                                                        \
      kp_logical(&kp_hover, 0, (down_), false, t);                             \
      w = (down_);                                                             \
    }                                                                          \
  } while (0)
  for (int n = 0; n < 12; n++) {
    for (int i = 0; i < 1000; i++)
      HOVER_FEED(0, false);
    for (int d = 0; d <= 250; d += 10)
      HOVER_FEED(d, d >= 73);
    for (int i = 0; i < 100; i++)
      HOVER_FEED(250, true);
    for (int d = 250; d >= 130; d -= 10)
      HOVER_FEED(d, d > 230); // Rapid Trigger lets go
    for (int i = 0; i < 1200; i++)
      HOVER_FEED(130 + ((i / 150) % 2) * 18, false); // hovers 0.6 s
    for (int d = 130; d >= 0; d -= 5)
      HOVER_FEED(d, false);
  }
  for (int i = 0; i < 1000; i++)
    HOVER_FEED(0, false);
#undef HOVER_FEED
  kp_summary_t s;
  kp_suggestion_t g;
  kp_summary(&kp_hover, 0, &s);
  kp_suggest(&kp_hover, 0, &g);
  CHECK(s.strokes == 12, "r6 kp hover: %u strokes (12)", s.strokes);
  CHECK(s.rest_wobble <= 2,
        "r6 kp hover: rest wobble %u learned from a finger hovering half way down "
        "(the sensor rests at exactly 0)", s.rest_wobble);
  printf("r6 Key Print: a finger hovering after a Rapid Trigger let-go: rest wobble %u, "
         "suggested actuation %u, intent point %u\n", s.rest_wobble, g.actuation, g.it_point);
}

// 2.25: the keyboard-only actuation and Rapid Trigger keys (ob_*)
static void test_223_onboard(void) {
  // Steps: about 0.1 mm and 0.05 mm on the 4 mm default travel
  CHECK(OB_AP_STEP == 6 && OB_RT_STEP == 3, "steps %d %d", OB_AP_STEP,
        OB_RT_STEP);
  // Every value moves by the same amount, so the keys keep their differences
  uint8_t p = 116, d = 11, u = 20;
  CHECK(ob_move(&p, &d, &u, 3 * OB_AP_STEP, 0) && p == 134 && d == 11 &&
            u == 20,
        "3 steps deeper: %u %u %u", p, d, u);
  CHECK(ob_move(&p, &d, &u, 0, -2 * OB_RT_STEP) && p == 134 && d == 5 &&
            u == 14,
        "RT 2 steps finer, both distances: %u %u %u", p, d, u);
  // Limits: never past the program's ranges
  p = 245, d = 58, u = 0;
  CHECK(ob_move(&p, &d, &u, OB_AP_STEP, OB_RT_STEP) && p == OB_AP_MAX &&
            d == OB_RT_MAX && u == 0,
        "deeper at the end stops at 250 / 60, rt_up 0 stays 0: %u %u %u", p,
        d, u);
  CHECK(!ob_move(&p, &d, &u, OB_AP_STEP, OB_RT_STEP), "at the end: no change");
  p = 7, d = 2, u = 1;
  CHECK(ob_move(&p, &d, &u, -OB_AP_STEP, -OB_RT_STEP) && p == OB_AP_MIN &&
            d == OB_RT_MIN && u == OB_RT_MIN,
        "higher at the top stops at 4 / 1: %u %u %u", p, d, u);
  CHECK(!ob_move(&p, &d, &u, -40 * OB_AP_STEP, -40 * OB_RT_STEP),
        "at the top: no change");
  // Rapid Trigger off stays off, whatever the RT steps
  p = 100, d = 0, u = 0;
  CHECK(!ob_move(&p, &d, &u, 0, 5 * OB_RT_STEP) && d == 0 && u == 0,
        "RT off untouched");
  CHECK(ob_move(&p, &d, &u, -OB_AP_STEP, 5 * OB_RT_STEP) && p == 94 && d == 0,
        "RT off: only the actuation point moves");
  // A value already past a range (another program) is not pulled back the
  // other way, and moves toward the range when asked
  p = 252, d = 80, u = 70;
  CHECK(!ob_move(&p, &d, &u, OB_AP_STEP, OB_RT_STEP) && p == 252 && d == 80,
        "past the range: deeper leaves it");
  CHECK(ob_move(&p, &d, &u, -OB_AP_STEP, -OB_RT_STEP) && p == 246 && d == 77 &&
            u == 67,
        "past the range: higher / finer moves it in: %u %u %u", p, d, u);
  // Steps waiting add up, at most OB_STEPS_MAX either way
  int8_t s = 0;
  for (int i = 0; i < 100; i++)
    s = ob_add(s, 1);
  CHECK(s == OB_STEPS_MAX, "steps up to %d", s);
  s = ob_add(s, -1);
  CHECK(s == OB_STEPS_MAX - 1, "one back");
  for (int i = 0; i < 100; i++)
    s = ob_add(s, -1);
  CHECK(s == -OB_STEPS_MAX, "steps down to %d", s);
  // OB_STEPS_MAX steps cover the whole range either way
  CHECK(OB_STEPS_MAX * OB_AP_STEP >= OB_AP_MAX - OB_AP_MIN &&
            OB_STEPS_MAX * OB_RT_STEP >= OB_RT_MAX - OB_RT_MIN,
        "the step count covers the ranges");
  // Readout: 116 units = 1.82 mm -> 18 tenths; RT 11 = 0.17 mm -> 17
  // hundredths; never past 99
  CHECK(ob_readout(116, 100) == 18 && ob_readout(11, 10) == 17 &&
            ob_readout(0, 10) == 0 && ob_readout(250, 100) == 39 &&
            ob_readout(255, 10) == 99,
        "readout %u %u %u", ob_readout(116, 100), ob_readout(11, 10),
        ob_readout(250, 100));
}

int main(void) {
  test_dead_zone();
  test_speed();
  test_speed_store();
  test_speed_fast_loop();
  test_fast_tap_fires_early();
  test_slow_sink_waits_for_actuation();
  test_hold_stays_quick_lift_releases();
  test_noise_never_fires();
  test_key_print_learns();
  test_wobble_learned();
  test_pairs();
  test_pair_last_change();
  test_pair_retaps();
  test_stopped_records_nothing();
  test_ultra_click();
  test_single_spike_does_not_fire();
  test_block_only_firm_point();
  test_bump_guard();
  test_key_print_intent();
  test_kp_suggest_not_slower();
  test_pair_socd();
  test_intent_with_rapid_trigger();
  test_lowest_effective();
  test_lowest_fires_low_and_loosens();
  test_34_evidence();
  test_34_probe();
  test_34_rapid_trigger();
  test_34_low_firm_sinks();
  test_40_floors();
  test_40_locked();
  test_40_lift();
  test_40_plain();
  test_lowest_catches_brushes();
  test_lowest_fast_shallow_tap_is_kept();
  test_lowest_ad_taps_kept();
  test_lowest_bounds_and_recovery();
  test_lowest_resting_finger();
  test_lowest_slow_sinks();
  test_lowest_rest_wobble();
  test_lowest_rapid_trigger();
  test_lowest_noise();
  test_key_print_unfired();
  test_bump_clock_wrap();
  test_dks_keeps_intent();
  test_dead_zone_no_speed_spike();
  test_intent_rearms_when_still();
  test_intent_rt_like_libhmk();
  test_hold_guard();
  test_lowest_user_top_dead_zone();
  test_key_print_shallow_fires();
  test_key_print_wobble_no_ratchet();
  test_key_print_noisy_rest();
  test_key_print_clock();
  test_208_scan_rate();
  test_208_fast_scan_noise();
  test_208_ladder();
  test_208_reach_keys();
  test_208_taps_never_dropped();
  test_208_dropped_press_loosens();
  test_208_mark_misclick();
  test_210_firm_only();
  test_210_trim();
  test_210_missed();
  test_210_soak();
  test_210_outcomes();
  test_208_neighbour_table();
  test_208_shadow_sympathetic();
  test_208_shadow_chords();
  test_208_shadow_rules();
  test_208_shadow_bump();
  test_208_noise();
  test_210_reset_chatter();
  test_210_shallow_hold_lets_go();
  test_210_speed_scale();
  test_210_noise_sampled();
  test_210_rebound();
  test_210_rt_guard();
  test_211_echo();
  test_211_trial();
  test_2178_slow_letgo_releases();
  test_2178_repress_not_intent_fire();
  test_r6_firm_under_intent_point();
  test_r6_kp_hover();
  test_223_onboard();
  printf("%d checks, %d failed\n", checks, failed);
  return failed ? 1 : 0;
}
