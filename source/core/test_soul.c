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
    const bool now =
        intent_step_rt(&s->st, &eff, firm, s->rt_down, s->rt_up, true,
                       soul_dead_zone(&eff, s->d), s->d, s->t, false);
    lp_feed(&s->k, &s->l, s->d, s->ap, &s->st, s->t);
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
    lp_effective(&s->user, &s->l, s->ap, &eff, &firm);
    s->t += DT;
    s->d = (uint8_t)(d + 0.5);
    const bool before = s->st.pressed;
    const bool now =
        intent_step_rt(&s->st, &eff, firm, s->rt_down, s->rt_up, true,
                       soul_dead_zone(&eff, s->d), s->d, s->t, false);
    lp_feed(&s->k, &s->l, s->d, s->ap, &s->st, s->t);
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
  CHECK(s.l.speed == LP_SPEED_DEFAULT - 1, "lp loosened below the default after 32 clean presses (%d)",
        s.l.speed);
  for (int i = 0; i < 2000; i++)
    lps_press(&s, 128, 10, 40);
  CHECK(s.l.speed >= LP_SPEED_MIN && s.l.speed < LP_SPEED_DEFAULT &&
            s.l.firm >= LP_FIRM_MIN && s.l.firm < LP_FIRM_DEFAULT,
        "lp clean play: looser, never past the floor (%d/%d)", s.l.speed, s.l.firm);
  CHECK(s.k.misclicks == 0, "lp: no misclicks on clean play");
  // Tightened by hand: a run of LP_LOOSEN_AFTER clean presses undoes one step
  lps_init(&s, 128);
  for (int i = 0; i < 8; i++)
    lps_press(&s, 128, 10, 40);
  s.l.speed = 9;
  s.l.firm = LP_FIRM_DEFAULT + 2 * LP_FIRM_STEP;
  for (int i = 0; i < LP_LOOSEN_AFTER; i++)
    lps_press(&s, 128, 10, 40);
  CHECK(s.l.speed == 8 && s.l.firm == LP_FIRM_DEFAULT + LP_FIRM_STEP,
        "lp loosened one step after %d clean presses (%d/%d)", LP_LOOSEN_AFTER,
        s.l.speed, s.l.firm);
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
  // The firm point stops at the key's own actuation point: no use going on
  lps_init(&s, 40);
  for (int i = 0; i < 8; i++)
    lps_press(&s, 160, 12, 40);
  for (int i = 0; i < 20; i++) {
    lps_move(&s, 44, 300);
    lps_move(&s, 0, 300);
  }
  CHECK(s.l.firm <= 41, "lp: firm point not raised past the actuation cap (%d)", s.l.firm);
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
  CHECK(s.l.speed <= LP_SPEED_MAX && s.l.firm <= LP_FIRM_MAX,
        "lp: bounded (%d/%d)", s.l.speed, s.l.firm);
  CHECK(s.l.firm > LP_FIRM_DEFAULT, "lp: firm point raised (%d)", s.l.firm);
  int n = 0;
  while ((s.l.speed > LP_SPEED_DEFAULT || s.l.firm > LP_FIRM_DEFAULT) && n < 1000) {
    lps_tap(&s, 160, 14, 40, 14);
    n++;
  }
  CHECK(n <= 120, "lp: back to the defaults after %d clean presses", n);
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
  CHECK(lp_feed(&k, &l, 0, 128, &st, 1000), "lp: old values reported changed");
  CHECK(l.speed == LP_SPEED_MAX && l.firm == LP_FIRM_MAX && l.rest == LP_REST_MAX,
        "lp: old values clamped (%d/%d/%d)", l.speed, l.firm, l.rest);
  CHECK(!lp_feed(&k, &l, 0, 128, &st, 2000), "lp: then unchanged");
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
    changed |= lp_feed(&k, &l, 4, 128, &st, t);
    if (!k.in_stroke)
      ended = true;
  }
  CHECK(ended && changed && l.rest == 4, "lp: resting at 4 learned as rest (%d)", l.rest);
  CHECK(!k.in_stroke, "lp: no stroke left open");
  // Resting deep: rest stops at LP_REST_MAX
  lp_reset_key(&k, &l);
  for (int i = 0; i < 20 * 4000; i++) {
    t += 250;
    lp_feed(&k, &l, 30, 128, &st, t);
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
    lp_feed(&s.k, &s.l, d, s.ap, &s.st, s.t);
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
  sim_move(&s, 90, 400); // rose exactly rt_up
  CHECK(s.st.pressed, "strict: a rise of exactly rt_up holds");
  sim_move(&s, 89, 50);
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
  sim_move(&s, 72, 600);
  CHECK(!s.st.pressed && s.st.phase == INTENT_IDLE, "not continuous: reset at the firm point");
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
  // Rest wobble of 3 (a slow 0-3-0 drift)
  for (int r = 0; r < 5; r++)
    for (int i = 0; i <= 6; i++) {
      t += 20000;
      kp_feed(&k3, 0, (uint8_t)(i <= 3 ? i : 6 - i), t);
    }
  CHECK(k3.keys[0].rest_wobble == 3, "kp wobble %u", k3.keys[0].rest_wobble);
  int fires = 0;
  static const int tap[] = {0, 3, 6, 8, 8, 5, 2, 0};
  for (int n = 0; n < 10; n++) {
    for (int i = 0; i < 20; i++) {
      t += 500;
      kp_feed(&k3, 0, 0, t);
      const bool was = st.pressed;
      const bool p = intent_step_rt(&st, &k, 73, 0, 0, true, 0, 0, t, false);
      if (p != was)
        kp_logical(&k3, 0, p, st.by_intent, t);
    }
    for (unsigned i = 0; i < 8; i++) {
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
  for (int i = 0; i <= 60; i++) {
    t += 5000;
    kp_feed(&k3, 0, (uint8_t)(i <= 30 ? i : 60 - i), t);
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
  test_lowest_user_top_dead_zone();
  test_key_print_shallow_fires();
  test_key_print_wobble_no_ratchet();
  test_key_print_clock();
  printf("%d checks, %d failed\n", checks, failed);
  return failed ? 1 : 0;
}
