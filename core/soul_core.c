/*
 * Soul 68 HE key features: dead zones, Intent Trigger, Key Print.
 * See soul_core.h for what each one does.
 *
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later.
 */
#include "soul_core.h"

#include <string.h>

#define CLAMP(x, lo, hi) ((x) < (lo) ? (lo) : ((x) > (hi) ? (hi) : (x)))
#define MIN255(x) ((x) > 255u ? 255u : (x))

//--------------------------------------------------------------------+
// Dead zones
//--------------------------------------------------------------------+

uint8_t soul_dead_zone(const soul_key_t *k, uint8_t distance) {
  if (distance <= k->top_dz)
    return 0;
  if (k->bottom_dz && distance >= 255 - k->bottom_dz)
    return 255;
  return distance;
}

//--------------------------------------------------------------------+
// Speed over a short window. Taking the difference across a few samples
// (about 1.5 ms at the board's scan rate) keeps the one-unit flicker of the
// sensor well below any speed threshold.
//--------------------------------------------------------------------+

int32_t soul_speed_feed(soul_speed_t *s, uint8_t distance, uint32_t now_us) {
  if (s->count > 0) {
    const uint8_t prev =
        (uint8_t)((s->head + SOUL_SPEED_WINDOW - 1) % SOUL_SPEED_WINDOW);
    if (now_us - s->t[prev] < SOUL_SPEED_MIN_DT_US)
      return s->last;
  }
  s->stored++;
  s->t[s->head] = now_us;
  s->d[s->head] = distance;
  const uint8_t newest = s->head;
  s->head = (uint8_t)((s->head + 1) % SOUL_SPEED_WINDOW);
  if (s->count < SOUL_SPEED_WINDOW)
    s->count++;
  if (s->count < 2)
    return 0;
  // Oldest sample still in the window
  const uint8_t oldest =
      s->count < SOUL_SPEED_WINDOW ? 0 : s->head; // head now points at oldest
  const uint32_t dt = now_us - s->t[oldest];
  if (dt == 0)
    return 0;
  const int32_t dd = (int32_t)s->d[newest] - (int32_t)s->d[oldest];
  // units per ms x16
  s->last = (int32_t)((int64_t)dd * 16000 / (int64_t)dt);
  return s->last;
}

//--------------------------------------------------------------------+
// Intent Trigger
//--------------------------------------------------------------------+

bool soul_intent_on(const soul_key_t *k) {
  return (k->flags & (SOUL_KEY_INTENT | SOUL_KEY_ULTRA)) != 0;
}

uint8_t soul_intent_point(const soul_key_t *k) {
  if (k->flags & SOUL_KEY_ULTRA)
    return SOUL_ULTRA_POINT;
  return k->it_point ? k->it_point : 1;
}

bool intent_step(intent_state_t *st, const soul_key_t *k, uint8_t actuation,
                 uint8_t distance, uint32_t now_us, bool block) {
  return intent_step_rt(st, k, actuation, 0, 0, distance, now_us, block);
}

bool intent_step_rt(intent_state_t *st, const soul_key_t *k, uint8_t actuation,
                    uint8_t rt_down, uint8_t rt_up, uint8_t distance,
                    uint32_t now_us, bool block) {
  // Rapid Trigger's own rule: no separate let-go distance = the press one
  if (rt_down && !rt_up)
    rt_up = rt_down;
  const int32_t speed = soul_speed_feed(&st->speed, distance, now_us);
  const int32_t commit = (int32_t)(k->it_speed ? k->it_speed : 1) * 16;
  const uint8_t lift = k->it_lift ? k->it_lift : 1;
  const uint8_t point = soul_intent_point(k);
  // Back near the top: always a clean release. Half the intent point, so
  // the key cannot chatter between the two.
  const uint8_t floor_ = (uint8_t)(point / 2);

  if (st->speed.stored != st->seen) {
    st->seen = st->speed.stored;
    st->run = speed >= commit ? (uint8_t)(st->run < 255 ? st->run + 1 : 255) : 0;
  }
  st->fast = false;

  switch (st->phase) {
  case INTENT_IDLE:
    if (actuation && distance >= actuation) {
      // The firm point: any press, however slow
      st->phase = INTENT_DOWN;
      st->extremum = distance;
      st->pressed = true;
      st->by_intent = false;
    } else if (distance > floor_ && st->run > 0) {
      st->fast = true;
      if (!block && distance >= point && st->run >= INTENT_RUN) {
        // A deliberate, fast press: fire at the intent point
        st->phase = INTENT_DOWN;
        st->extremum = distance;
        st->pressed = true;
        st->by_intent = true;
        st->fast = false;
      }
    }
    break;

  case INTENT_DOWN:
    if (distance > st->extremum)
      st->extremum = distance;
    if (distance <= floor_) {
      st->phase = INTENT_IDLE;
      st->pressed = false;
    } else if (rt_down ? st->extremum >= distance + rt_up
                       : st->extremum >= distance + lift && speed <= -commit) {
      // Rapid Trigger: let go as soon as the key has risen rt_up.
      // Without it, a quick lift: let go now. A slow, steady rise does not
      // get here, so a held key stays held.
      st->phase = INTENT_LIFTED;
      st->extremum = distance;
      st->pressed = false;
    }
    break;

  case INTENT_LIFTED:
    if (distance < st->extremum)
      st->extremum = distance;
    if (distance <= floor_) {
      st->phase = INTENT_IDLE;
    } else if (distance >= st->extremum + (rt_down ? rt_down : lift)) {
      // Pushed back down after a lift: press again, Rapid Trigger style
      st->phase = INTENT_DOWN;
      st->extremum = distance;
      st->pressed = true;
    }
    break;

  default:
    st->phase = INTENT_IDLE;
    st->pressed = false;
    break;
  }
  return st->pressed;
}

//--------------------------------------------------------------------+
// Bump guard
//--------------------------------------------------------------------+

void soul_bump_begin(soul_bump_t *b, uint32_t now_us) {
  b->count = 0;
  b->active = (int32_t)(b->until_us - now_us) > 0;
}

void soul_bump_note(soul_bump_t *b, const intent_state_t *st) {
  if (st->fast && b->count < 255)
    b->count++;
}

void soul_bump_end(soul_bump_t *b, uint32_t now_us) {
  if (b->count >= SOUL_BUMP_KEYS) {
    if (!b->active)
      b->trips++;
    b->until_us = now_us + SOUL_BUMP_US;
    if (b->until_us == 0)
      b->until_us = 1;
  }
}

//--------------------------------------------------------------------+
// Key Print
//--------------------------------------------------------------------+

// A stroke starts once the key is this far past its resting wobble
#define KP_STROKE_MARGIN 6
// Opposite keys pressed within this time of each other count as a change of
// direction
#define KP_PAIR_WINDOW_US 250000u
// About 0.6 mm on a 4 mm switch
#define KP_SHALLOW_DEFAULT 40

void kp_init(key_print_t *kp) {
  memset(kp, 0, sizeof(*kp));
  for (uint8_t i = 0; i < SOUL_NUM_PAIRS; i++) {
    kp->pairs[i].a = kp->pairs[i].b = 255;
    kp->pairs[i].pending = 255;
  }
}

void kp_start(key_print_t *kp, uint32_t now_us) {
  kp_pair_t pairs[SOUL_NUM_PAIRS];
  memcpy(pairs, kp->pairs, sizeof(pairs));
  kp_init(kp);
  for (uint8_t i = 0; i < SOUL_NUM_PAIRS; i++) {
    kp->pairs[i].a = pairs[i].a;
    kp->pairs[i].b = pairs[i].b;
  }
  kp->running = true;
  kp->started_us = now_us;
}

void kp_stop(key_print_t *kp) { kp->running = false; }

void kp_set_pair(key_print_t *kp, uint8_t slot, uint8_t a, uint8_t b) {
  if (slot >= SOUL_NUM_PAIRS)
    return;
  memset(&kp->pairs[slot], 0, sizeof(kp->pairs[slot]));
  kp->pairs[slot].a = a;
  kp->pairs[slot].b = b;
  kp->pairs[slot].pending = 255;
}

void kp_feed(key_print_t *kp, uint8_t key, uint8_t distance, uint32_t now_us) {
  if (!kp->running || key >= SOUL_NUM_KEYS)
    return;
  kp_key_t *k = &kp->keys[key];
  const int32_t speed = soul_speed_feed(&k->speed, distance, now_us);
  const uint16_t gate = (uint16_t)(k->rest_wobble + KP_STROKE_MARGIN);

  if (!k->in_stroke) {
    if (distance >= gate && speed > 0) {
      k->in_stroke = true;
      k->peak = distance;
      k->peak_down = speed;
      k->peak_up = 0;
      k->stroke_start_us = now_us;
    } else if (distance > k->rest_wobble && distance < gate &&
               speed < 16 && speed > -16) {
      // Slow movement near the top: the key's own wobble or a resting finger
      k->rest_wobble = distance;
    }
    return;
  }

  if (distance > k->peak)
    k->peak = distance;
  if (speed > k->peak_down)
    k->peak_down = speed;
  if (speed < k->peak_up)
    k->peak_up = speed;

  if (distance < gate) {
    // Stroke over
    k->in_stroke = false;
    if (k->stroke_intent) {
      // An intent fire counts as shallow when the stroke stayed well above how
      // deep you usually press (a third of it), or above 0.6 mm before there
      // is a usual
      k->stroke_intent = false;
      const bool shallow = k->strokes >= 4
                               ? (uint32_t)k->peak * 3 < k->sum_depth / k->strokes
                               : k->peak < KP_SHALLOW_DEFAULT;
      if (shallow && k->shallow_fires < 0xFFFF)
        k->shallow_fires++;
    }
    if (!k->stroke_fired && k->unfired < 0xFFFF) {
      k->unfired++;
      k->sum_unfired += k->peak;
      if (k->peak > k->unfired_max)
        k->unfired_max = k->peak;
    }
    k->stroke_fired = false;
    if (k->strokes < 0xFFFF) {
      k->strokes++;
      k->sum_depth += k->peak;
      k->sum_depth_sq += (uint32_t)k->peak * k->peak;
      k->sum_down += (uint32_t)k->peak_down;
      k->sum_up += (uint32_t)(-k->peak_up);
      k->sum_hold_ms += (now_us - k->stroke_start_us) / 1000u;
    }
  }
}

static void kp_pair_event(key_print_t *kp, kp_pair_t *p, uint8_t key,
                          uint8_t other, bool pressed, uint32_t now_us) {
  if (pressed) {
    if (kp->down[other]) {
      // Pressed the new direction before letting go of the old one
      p->pending = key;
    } else if (kp->release_us[other] &&
               now_us - kp->release_us[other] < KP_PAIR_WINDOW_US) {
      p->changes++;
      p->sum_gap_ms += (now_us - kp->release_us[other]) / 1000u;
    }
  } else {
    if (p->pending == other) {
      // The old direction was let go while the new one was already down
      p->changes++;
      p->overlaps++;
      p->sum_overlap_ms += (now_us - kp->press_us[other]) / 1000u;
      p->pending = 255;
    } else if (p->pending == key) {
      // The new key went up first: not a change of direction
      p->pending = 255;
    }
  }
}

void kp_logical(key_print_t *kp, uint8_t key, bool pressed, bool by_intent,
                uint32_t now_us) {
  if (key >= SOUL_NUM_KEYS)
    return;
  if (kp->running && pressed)
    kp->keys[key].stroke_fired = true;
  if (kp->running && pressed && by_intent) {
    kp_key_t *k = &kp->keys[key];
    if (k->intent_fires < 0xFFFF)
      k->intent_fires++;
    k->stroke_intent = true;
  }
  if (kp->running) {
    for (uint8_t i = 0; i < SOUL_NUM_PAIRS; i++) {
      kp_pair_t *p = &kp->pairs[i];
      if (p->a == key && p->b < SOUL_NUM_KEYS)
        kp_pair_event(kp, p, key, p->b, pressed, now_us);
      else if (p->b == key && p->a < SOUL_NUM_KEYS)
        kp_pair_event(kp, p, key, p->a, pressed, now_us);
    }
  }
  kp->down[key] = pressed;
  if (pressed)
    kp->press_us[key] = now_us;
  else
    kp->release_us[key] = now_us;
}

static uint32_t isqrt(uint32_t v) {
  uint32_t r = 0, bit = 1u << 30;
  while (bit > v)
    bit >>= 2;
  while (bit) {
    if (v >= r + bit) {
      v -= r + bit;
      r = (r >> 1) + bit;
    } else {
      r >>= 1;
    }
    bit >>= 2;
  }
  return r;
}

void kp_summary(const key_print_t *kp, uint8_t key, kp_summary_t *out) {
  memset(out, 0, sizeof(*out));
  if (key >= SOUL_NUM_KEYS)
    return;
  const kp_key_t *k = &kp->keys[key];
  out->strokes = k->strokes;
  out->rest_wobble = k->rest_wobble;
  out->intent_fires = (uint8_t)MIN255(k->intent_fires);
  out->shallow_fires = (uint8_t)MIN255(k->shallow_fires);
  if (!k->strokes)
    return;
  const uint32_t n = k->strokes;
  const uint32_t mean = k->sum_depth / n;
  const uint32_t mean_sq = k->sum_depth_sq / n;
  out->depth = (uint8_t)MIN255(mean);
  out->depth_sd = (uint8_t)MIN255(isqrt(mean_sq > mean * mean ? mean_sq - mean * mean : 0));
  out->down_speed = (uint8_t)MIN255(k->sum_down / n / 16);
  out->up_speed = (uint8_t)MIN255(k->sum_up / n / 16);
  out->hold_ms_4 = (uint8_t)MIN255(k->sum_hold_ms / n / 4);
}

void kp_unfired(const key_print_t *kp, uint8_t key, kp_unfired_t *out) {
  memset(out, 0, sizeof(*out));
  if (key >= SOUL_NUM_KEYS)
    return;
  const kp_key_t *k = &kp->keys[key];
  out->count = k->unfired;
  out->deepest = k->unfired_max;
  out->average = (uint8_t)(k->unfired ? MIN255(k->sum_unfired / k->unfired) : 0u);
}

uint8_t kp_pair_socd(const kp_pair_t *p) {
  if (p->a >= SOUL_NUM_KEYS || p->b >= SOUL_NUM_KEYS ||
      p->changes < KP_PAIR_MIN_CHANGES)
    return KP_SOCD_UNKNOWN;
  // Overlapping on at least a quarter of direction changes
  if (p->overlaps * 4u < p->changes)
    return KP_SOCD_NONE;
  // Long overlaps: you press the new direction in while still holding the old
  // one down, so let the deeper key take over as it goes past the old one.
  // Short overlaps: a finger roll, so the newest key wins at once.
  return p->sum_overlap_ms / p->overlaps >= 40 ? KP_SOCD_DEEPER : KP_SOCD_LAST;
}

bool kp_suggest(const key_print_t *kp, uint8_t key, kp_suggestion_t *out) {
  // Safe starting point: 1.0 mm actuation, 0.15 mm Rapid Trigger
  out->actuation = 73;
  out->rt_down = 11;
  out->rt_up = 11;
  out->it_speed = 6;
  out->it_point = 8;
  out->it_lift = 8;
  out->flags = 0;
  out->top_dz = 0;
  out->bottom_dz = 0;
  if (key >= SOUL_NUM_KEYS || kp->keys[key].strokes < KP_MIN_STROKES)
    return false;

  kp_summary_t s;
  kp_summary(kp, key, &s);

  // Actuation: clear of the resting wobble by about 0.15 mm, but no deeper
  // than about a third of how far you normally press the key
  const int32_t floor_ = s.rest_wobble + 11;
  const int32_t ceil_ = s.depth / 3;
  int32_t ap = floor_ > ceil_ ? floor_ : (floor_ + ceil_) / 2;
  out->actuation = (uint8_t)CLAMP(ap, 8, 200);

  // Rapid Trigger: about an eighth of your usual stroke, at least clear of
  // the wobble and of how much your stroke depth wanders
  int32_t rt = s.depth / 8;
  if (rt < s.rest_wobble + 2)
    rt = s.rest_wobble + 2;
  if (rt < s.depth_sd / 2)
    rt = s.depth_sd / 2;
  out->rt_down = (uint8_t)CLAMP(rt, 4, 36);
  // If you let go faster than you press, release a little sooner too
  out->rt_up = out->rt_down;
  if (s.up_speed > s.down_speed)
    out->rt_up = (uint8_t)CLAMP(rt * 3 / 4, 4, 36);

  // Intent Trigger: fire on anything at least half as fast as your usual press,
  // never below 2 units/ms so a resting finger cannot do it
  out->it_speed = (uint8_t)CLAMP(s.down_speed / 2, 2, 60);
  out->it_point = (uint8_t)CLAMP(s.rest_wobble + 6, 6, 40);
  out->it_lift = out->rt_up;

  // Learned together with Intent Trigger: if more than one in five intent
  // fires stayed shallow, the key fired on movements you did not mean, so ask
  // for a faster press and a slightly deeper point
  const kp_key_t *k = &kp->keys[key];
  const bool noisy = k->intent_fires >= 5 && k->shallow_fires * 5u > k->intent_fires;
  if (noisy) {
    out->it_speed = (uint8_t)CLAMP(out->it_speed * 3 / 2 + 1, 2, 60);
    out->it_point = (uint8_t)CLAMP(out->it_point + 4, 6, 40);
    out->flags |= KP_SUGGEST_INTENT_STRICTER;
  }
  // Ultra Click fixes the point at 0.10 mm: only for a key that sits still
  // at rest and is not firing by accident
  if (!noisy && s.rest_wobble + 2 <= SOUL_ULTRA_POINT)
    out->flags |= KP_SUGGEST_ULTRA_OK;

  // Dead zones. Top: just over the wobble of a resting finger, so it reads 0
  // and can never look like a press; always below the points that fire (and
  // below 0.10 mm when Ultra Click suits the key).
  int32_t top = s.rest_wobble + 1;
  if (out->flags & KP_SUGGEST_ULTRA_OK && top > SOUL_ULTRA_POINT - 1)
    top = SOUL_ULTRA_POINT - 1;
  if (top >= out->it_point)
    top = out->it_point - 1;
  out->top_dz = (uint8_t)CLAMP(top, 0, 30);
  // Bottom: only if you press the key all the way down. The last sliver of
  // travel reads as fully down, so the key bouncing on the bottom can never
  // look like a Rapid Trigger let-go. Kept to 6 units (0.1 mm) at most: a
  // bigger zone would make Rapid Trigger let go later after a bottom-out.
  if (s.depth >= 235)
    out->bottom_dz = (uint8_t)CLAMP(255 - s.depth + 1, 2, 6);
  return true;
}

//--------------------------------------------------------------------+
// Lowest point mode
//--------------------------------------------------------------------+

uint8_t lp_point(const lp_learned_t *l) {
  const uint32_t rest = l->rest > LP_REST_MAX ? LP_REST_MAX : l->rest;
  return (uint8_t)(rest + 2 > SOUL_ULTRA_POINT ? rest + 2 : SOUL_ULTRA_POINT);
}

void lp_effective(const soul_key_t *user, const lp_learned_t *l,
                  uint8_t actuation, soul_key_t *out, uint8_t *firm) {
  const uint8_t point = lp_point(l);
  *out = *user;
  out->flags = (uint8_t)((user->flags & SOUL_KEY_PRINT) | SOUL_KEY_INTENT);
  out->it_point = point;
  out->it_speed = (uint8_t)CLAMP(l->speed, LP_SPEED_MIN, LP_SPEED_MAX);
  out->top_dz = l->rest < point ? l->rest : (uint8_t)(point - 1);
  if (!out->it_lift)
    out->it_lift = 8;
  uint32_t f = CLAMP(l->firm, LP_FIRM_MIN, LP_FIRM_MAX);
  if (actuation && f > actuation)
    f = actuation; // never later than the key's own actuation point
  if (f < (uint32_t)point + 2)
    f = (uint32_t)point + 2;
  *firm = (uint8_t)f;
}

void lp_reset_key(lp_key_t *k, lp_learned_t *l) {
  memset(k, 0, sizeof(*k));
  const lp_learned_t def = LP_LEARNED_DEFAULT;
  *l = def;
}

// The stroke counts as shallow: well above how deep this key is usually
// pressed (a third of it), or above 0.6 mm until that is known
static bool lp_shallow(const lp_key_t *k) {
  if (k->depth_n >= 4)
    return (uint32_t)k->peak * 3 * 16 < k->depth_x16;
  return k->peak < LP_FIRM_DEFAULT;
}

static bool lp_stroke_end(lp_key_t *k, lp_learned_t *l) {
  const lp_learned_t before = *l;
  if (!k->fired) {
    // Went back up without firing. Small and slow = movement at rest: the
    // top dead zone grows towards it, a small step at a time
    if (k->peak <= LP_REST_MAX && k->peak > l->rest &&
        k->max_speed < (int32_t)l->speed * 16) {
      const uint32_t r = (uint32_t)l->rest + LP_REST_STEP;
      l->rest = (uint8_t)(k->peak < r ? k->peak : r);
    }
  } else {
    if (k->presses < 0xFFFF)
      k->presses++;
    const bool shallow = lp_shallow(k);
    // Only just fast enough to fire (under twice the limit)
    const bool marginal = k->fire_speed < (int32_t)l->speed * 2 * 16;
    if (shallow && (k->fired_intent ? marginal : true)) {
      if (k->misclicks < 0xFFFF)
        k->misclicks++;
      k->clean_run = 0;
      if (k->fired_intent) {
        const uint32_t step = l->speed / 4 ? l->speed / 4 : 1;
        l->speed = (uint8_t)CLAMP(l->speed + step, LP_SPEED_MIN, LP_SPEED_MAX);
      } else {
        l->firm = (uint8_t)CLAMP(l->firm + LP_FIRM_STEP, LP_FIRM_MIN, LP_FIRM_MAX);
      }
    } else {
      // A clean press: learn how deep it usually goes
      if (!k->depth_n)
        k->depth_x16 = (uint16_t)(k->peak * 16);
      else
        k->depth_x16 = (uint16_t)(k->depth_x16 + ((int32_t)k->peak * 16 - k->depth_x16) / 8);
      if (k->depth_n < 255)
        k->depth_n++;
      if (++k->clean_run >= LP_LOOSEN_AFTER) {
        k->clean_run = 0;
        if (l->speed > LP_SPEED_MIN)
          l->speed--;
        if (l->firm > LP_FIRM_MIN)
          l->firm--;
        if (l->rest)
          l->rest--; // relearned at once if the wobble is still there
      }
    }
  }
  k->in_stroke = false;
  return memcmp(&before, l, sizeof(before)) != 0;
}

bool lp_feed(lp_key_t *k, lp_learned_t *l, uint8_t raw,
             const intent_state_t *st) {
  const uint32_t gate = (uint32_t)l->rest + 2;
  const bool rising = st->pressed && !k->was_pressed;
  k->was_pressed = st->pressed;
  if (!k->in_stroke) {
    if (raw < gate && !rising)
      return false;
    k->in_stroke = true;
    k->fired = k->fired_intent = false;
    k->peak = raw;
    k->fire_speed = k->max_speed = 0;
  }
  if (raw > k->peak)
    k->peak = raw;
  if (st->speed.last > k->max_speed)
    k->max_speed = st->speed.last;
  if (rising && !k->fired) {
    // Only the first press of a stroke is judged (Rapid Trigger re-presses
    // after a lift are deliberate)
    k->fired = true;
    k->fired_intent = st->by_intent;
    k->fire_speed = st->speed.last;
  }
  if (raw < gate && !st->pressed)
    return lp_stroke_end(k, l);
  return false;
}
