/* Host tests for soul_core.c: make -C core test */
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
    bool now = intent_step_rt(&s->st, &s->k, s->ap, s->rt_down, s->rt_up, s->d,
                              s->t, false);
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
  // A SLOW rise of 0.2 mm lets go (Rapid Trigger needs no speed); Intent
  // Trigger alone would keep holding here
  sim_move(&s, 130, 1000);
  CHECK(!s.st.pressed, "IT+RT: slow rise of 16 let go");
  CHECK(s.released_at >= 133 && s.released_at <= 136, "IT+RT: let go after rising rt_up (at %d)", s.released_at);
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
    lp_effective(&s->user, &s->l, s->ap, &eff, &firm);
    int d = from + (to - from) * i / steps;
    s->t += DT;
    s->d = (uint8_t)d;
    const bool before = s->st.pressed;
    const bool now = intent_step_rt(&s->st, &eff, firm, s->rt_down, s->rt_up,
                                    soul_dead_zone(&eff, s->d), s->t, false);
    lp_feed(&s->k, &s->l, s->d, &s->st);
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
  CHECK(e.it_speed == LP_SPEED_DEFAULT && e.top_dz == 0 && e.bottom_dz == 3 &&
            e.it_lift == 9, "lp keeps the user's let-go and bottom zone");
  CHECK(firm == LP_FIRM_DEFAULT, "lp firm 0.6 mm (%d)", firm);
  lp_effective(&u, &l, 20, &e, &firm);
  CHECK(firm == 20, "lp firm never past the key's actuation (%d)", firm);
  lp_effective(&u, &l, 3, &e, &firm);
  CHECK(firm == SOUL_ULTRA_POINT + 2, "lp firm stays past the point (%d)", firm);
  l.rest = 9;
  lp_effective(&u, &l, 128, &e, &firm);
  CHECK(e.it_point == 11 && e.top_dz == 9, "lp point just past the rest (%d/%d)",
        e.it_point, e.top_dz);
  l.rest = 200;
  CHECK(lp_point(&l) == LP_REST_MAX + 2, "lp rest capped");
}

static void test_lowest_fires_low_and_loosens(void) {
  lps_t s;
  lps_init(&s, 128);
  // Deliberate presses: 2 mm in 10 ms (about 13 units/ms), always deep
  for (int i = 0; i < LP_LOOSEN_AFTER; i++) {
    s.fired_at = -1;
    lps_press(&s, 128, 10, 40);
    CHECK(s.fired_at >= SOUL_ULTRA_POINT && s.fired_at <= 20,
          "lp deliberate press fires low (%d)", s.fired_at);
  }
  CHECK(s.k.presses == LP_LOOSEN_AFTER && s.k.misclicks == 0,
        "lp presses %d misclicks %d", s.k.presses, s.k.misclicks);
  CHECK(s.l.speed == LP_SPEED_DEFAULT - 1, "lp loosened after a clean run (%d)",
        s.l.speed);
  for (int i = 0; i < 20 * LP_LOOSEN_AFTER; i++)
    lps_press(&s, 128, 10, 40);
  CHECK(s.l.speed == LP_SPEED_MIN && s.l.firm == LP_FIRM_MIN,
        "lp never looser than the floor (%d/%d)", s.l.speed, s.l.firm);
  CHECK(s.k.misclicks == 0, "lp: no misclicks on clean play");
}

static void test_lowest_catches_brushes(void) {
  lps_t s;
  lps_init(&s, 128);
  // Learn the usual depth first
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  const uint16_t clean = s.k.presses;
  // A finger brushing the key: about 8 units/ms down to 0.3 mm and back.
  // Fires at first (over the limit of 6), then the key learns.
  int fired_brushes = 0, last = 0;
  for (int i = 0; i < 12; i++) {
    const int before = s.fires;
    lps_move(&s, 20, 2.5);
    lps_move(&s, 0, 6);
    lps_move(&s, 0, 30);
    last = s.fires - before;
    fired_brushes += last;
  }
  CHECK(fired_brushes >= 1 && fired_brushes <= 3, "lp brushes that fired: %d",
        fired_brushes);
  CHECK(last == 0, "lp: brushes stop firing once learned");
  CHECK(s.k.misclicks == fired_brushes && s.k.presses == clean + fired_brushes,
        "lp misclicks counted (%d of %d)", s.k.misclicks, s.k.presses);
  CHECK(s.l.speed > LP_SPEED_DEFAULT, "lp speed limit raised (%d)", s.l.speed);
  // A real press is still fast enough and still fires at the lowest point
  s.fired_at = -1;
  lps_press(&s, 160, 10, 40);
  CHECK(s.fired_at >= SOUL_ULTRA_POINT && s.fired_at <= 24,
        "lp real press still fires low (%d)", s.fired_at);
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

static void test_lowest_slow_sinks(void) {
  lps_t s;
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  // A resting finger sinking slowly past the firm point and back up
  int fired = 0;
  for (int i = 0; i < 10; i++) {
    const int before = s.fires;
    lps_move(&s, 44, 300);
    lps_move(&s, 0, 300);
    fired += s.fires - before;
  }
  CHECK(fired >= 1 && fired <= 3, "lp slow sinks that fired: %d", fired);
  CHECK(s.l.firm > 44, "lp firm point moved past the sink (%d)", s.l.firm);
  // A slow deliberate press still fires at the firm point
  s.fired_at = -1;
  lps_press(&s, 160, 200, 40);
  CHECK(s.fired_at == s.l.firm || s.fired_at == s.l.firm + 1,
        "lp slow press fires at the firm point (%d / %d)", s.fired_at, s.l.firm);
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
    intent_step_rt(&s.st, &eff, firm, 0, 0, soul_dead_zone(&eff, d), s.t, false);
    lp_feed(&s.k, &s.l, d, &s.st);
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

int main(void) {
  test_dead_zone();
  test_speed();
  test_speed_fast_loop();
  test_fast_tap_fires_early();
  test_slow_sink_waits_for_actuation();
  test_hold_stays_quick_lift_releases();
  test_noise_never_fires();
  test_key_print_learns();
  test_wobble_learned();
  test_pairs();
  test_stopped_records_nothing();
  test_ultra_click();
  test_single_spike_does_not_fire();
  test_block_only_firm_point();
  test_bump_guard();
  test_key_print_intent();
  test_pair_socd();
  test_intent_with_rapid_trigger();
  test_lowest_effective();
  test_lowest_fires_low_and_loosens();
  test_lowest_catches_brushes();
  test_lowest_fast_shallow_tap_is_kept();
  test_lowest_slow_sinks();
  test_lowest_rest_wobble();
  test_lowest_rapid_trigger();
  test_lowest_noise();
  test_key_print_unfired();
  printf("%d checks, %d failed\n", checks, failed);
  return failed ? 1 : 0;
}
