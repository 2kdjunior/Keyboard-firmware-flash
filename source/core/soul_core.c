/*
 * Soul 68 HE key features: dead zones, Intent Trigger, Key Print.
 * See soul_core.h for what each one does.
 *
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later.
 */
#include "soul_core.h"

#include <stddef.h>
#include <string.h>

#define CLAMP(x, lo, hi) ((x) < (lo) ? (lo) : ((x) > (hi) ? (hi) : (x)))
#define MIN255(x) ((x) > 255u ? 255u : (x))
// For what runs once a press or once a command, not on every scan: small
// beats fast on a chip whose flash is nearly full (the generic Soul AT32)
#if defined(__arm__) && !defined(__clang__)
#define KP_SMALL __attribute__((optimize("Os")))
#else
#define KP_SMALL
#endif
// What only a command or a power-up runs is small on a CH32V build at its
// flash limit as well (ROOM_COLD of fw/include/soul_room.h, which this file,
// built on a PC too, does not include). Never what a press or a scan runs
#if defined(SOUL_ROOM) && defined(__riscv) && !defined(__clang__) &&           \
    !defined(__OPTIMIZE_SIZE__)
#define KP_COLD                                                                \
  __attribute__((                                                              \
      optimize("Os", "no-move-loop-invariants", "no-schedule-insns2")))
#else
#define KP_COLD
#endif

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
// Speed over a short time (SOUL_SPEED_SPAN_US, about 1.5-2 ms). Taking the
// difference across that time keeps the one-unit flicker of the sensor well
// below any speed threshold, at any scan rate.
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
  // The newest sample at least SOUL_SPEED_SPAN_US old, else the oldest kept
  uint8_t from =
      s->count < SOUL_SPEED_WINDOW ? 0 : s->head; // head now points at oldest
  // Back from the newest: (newest - j) round the window, one step at a time
  // (r6: the same samples as the modulo per step, in half the instructions;
  // this runs for every key in every frame)
  uint32_t i = newest;
  for (uint32_t j = 1; j < s->count; j++) {
    i = i ? i - 1u : SOUL_SPEED_WINDOW - 1u;
    if (now_us - s->t[i] >= SOUL_SPEED_SPAN_US) {
      from = (uint8_t)i;
      break;
    }
  }
  const uint32_t dt = now_us - s->t[from];
  if (dt == 0)
    return 0;
  const int32_t dd = (int32_t)s->d[newest] - (int32_t)s->d[from];
  s->last = soul_speed_scale(dd, dt);
  return s->last;
}

KP_SMALL int32_t soul_speed_again(soul_speed_t *s) {
  // As soul_speed_feed after it stored the newest sample
  if (s->count < 2)
    return s->last;
  uint32_t i = s->head;
  const uint32_t newest = (i + SOUL_SPEED_WINDOW - 1u) % SOUL_SPEED_WINDOW;
  const uint32_t oldest = s->count < SOUL_SPEED_WINDOW ? 0 : i;
  i = newest;
  while (i != oldest) {
    i = (i + SOUL_SPEED_WINDOW - 1u) % SOUL_SPEED_WINDOW;
    if (s->t[newest] - s->t[i] >= SOUL_SPEED_SPAN_US)
      break;
  }
  const uint32_t dt = s->t[newest] - s->t[i];
  if (dt)
    s->last = soul_speed_scale((int32_t)s->d[newest] - (int32_t)s->d[i], dt);
  return s->last;
}

int32_t soul_speed_scale(int32_t dd, uint32_t dt) {
  // units per ms x16. |dd| <= 255, so dd * 16000 fits in 32 bits, and any
  // dt above it gives 0 (as the 64-bit division did): one hardware divide
  // instead of a 64-bit library call for every key in every frame (2.10)
  if (dt > (uint32_t)INT32_MAX)
    return 0;
  return dd * 16000 / (int32_t)dt;
}

//--------------------------------------------------------------------+
// Intent Trigger
//--------------------------------------------------------------------+

bool soul_letgo(uint8_t extremum, uint8_t distance, uint32_t need,
                int32_t speed, int32_t min_speed, bool held) {
  if (held && extremum > 255 - SOUL_HOLD_BOTTOM)
    extremum = 255 - SOUL_HOLD_BOTTOM;
  if (distance >= extremum || (uint32_t)(extremum - distance) < need)
    return false;
  if (!held)
    return !min_speed || speed <= -min_speed;
  // A hold: a quick let-go, or with Rapid Trigger a clear rise
  if (speed <= -(min_speed > SOUL_LETGO_SPEED ? min_speed : SOUL_LETGO_SPEED))
    return true;
  return !min_speed && extremum - distance >= SOUL_HOLD_LIFT;
}

soul_points_t soul_points = {SOUL_ULTRA_POINT, SOUL_REBOUND_POINT};

#if SOUL_REBOUND
void soul_rebound_arm(soul_rebound_t *r, uint8_t distance, uint32_t now_us) {
  r->armed = true;
  r->low = distance;
  r->top_us = now_us;
}

uint8_t soul_rebound_need(soul_rebound_t *r, uint8_t distance,
                          uint32_t now_us) {
  if (!r->armed)
    return 0;
  if (distance < r->low) {
    // Still coming up: the turnaround is later
    r->low = distance;
    r->top_us = now_us;
  }
  if (now_us - r->top_us >= SOUL_REBOUND_US) {
    r->armed = false;
    return 0;
  }
  return soul_points.rebound;
}
#endif

// Rapid Trigger noise guard: the reading at a new extremum (left out with
// the rebound guard)
#define RT_EXT_SET(st)                                                         \
  do {                                                                         \
    if (SOUL_REBOUND)                                                          \
      (st)->ext_adc = (st)->adc;                                               \
  } while (0)

// Rapid Trigger noise guard: has the reading moved far enough from the
// extremum (up = towards the top)?
static bool rt_moved(const intent_state_t *st, bool up) {
  if (!SOUL_REBOUND || !st->rt_guard)
    return true;
  return up ? (uint32_t)st->ext_adc >= (uint32_t)st->adc + st->rt_guard
            : (uint32_t)st->adc >= (uint32_t)st->ext_adc + st->rt_guard;
}

bool soul_intent_on(const soul_key_t *k) {
  return (k->flags & (SOUL_KEY_INTENT | SOUL_KEY_ULTRA)) != 0;
}

uint8_t soul_intent_point(const soul_key_t *k) {
  if (k->flags & SOUL_KEY_ULTRA)
    return soul_points.ultra;
  return k->it_point ? k->it_point : 1;
}

bool intent_step(intent_state_t *st, const soul_key_t *k, uint8_t actuation,
                 uint8_t distance, uint32_t now_us, bool block) {
  return intent_step_rt(st, k, actuation, 0, 0, true, distance, distance,
                        now_us, block);
}

bool intent_step_rt(intent_state_t *st, const soul_key_t *k, uint8_t actuation,
                    uint8_t rt_down, uint8_t rt_up, bool continuous,
                    uint8_t distance, uint8_t raw, uint32_t now_us,
                    bool block) {
  return intent_step_cfm(st, k, actuation, rt_down, rt_up, continuous, distance,
                         raw, now_us, block, INTENT_CONFIRM_US);
}

bool intent_step_cfm(intent_state_t *st, const soul_key_t *k, uint8_t actuation,
                     uint8_t rt_down, uint8_t rt_up, bool continuous,
                     uint8_t distance, uint8_t raw, uint32_t now_us,
                     bool block, uint32_t confirm_us) {
  // Rapid Trigger's own rule: no separate let-go distance = the press one
  if (rt_down && !rt_up)
    rt_up = rt_down;
  // Speed from the travel before dead zones: leaving a top dead zone makes the
  // travel jump from 0, which must not look like a fast press
  const int32_t speed = soul_speed_feed(&st->speed, raw, now_us);
  const int32_t commit = (int32_t)(k->it_speed ? k->it_speed : 1) * 16;
  const uint8_t lift = k->it_lift ? k->it_lift : 1;
  const uint8_t point = soul_intent_point(k);
  // Without Rapid Trigger, a pressed key still under this is at rest: the
  // intent point, or a firm point under it (a key still over the firm point
  // would only press again)
  const uint8_t rest_under = actuation && actuation < point ? actuation : point;
  // Back near the top: always a clean release. Half the intent point, so
  // the key cannot chatter between the two; half the firm point when that is
  // under the intent point (the two are separate settings): a key pressed at
  // the firm point and let go at half the intent point pressed again at once,
  // a resting finger typed a key 120 times a second (r6). A key not yet
  // pressed still counts as moving fast from half the intent point.
  const uint8_t floor_ = (uint8_t)(rest_under / 2);
  // Rapid Trigger without Continuous stops once the key rises back over the
  // point the press fired at (libhmk resets at the actuation point)
  const uint8_t fired_at = st->by_intent || !actuation ? point : actuation;
  const bool reset = rt_down && !continuous && distance < fired_at;
  // While pressed, the reset point has the plain key's hysteresis (up to 6
  // units, at most half the point): a finger resting right on the point the
  // press fired at must not chatter between press and reset (2.10)
  const uint8_t hyst = fired_at / 2 < 6 ? fired_at / 2 : 6;
  const bool reset_down = reset && distance + hyst <= fired_at;
  // With Rapid Trigger, back under the intent point is a let-go, held or not
  // (see INTENT_DOWN). A firm point under the intent point (the two are
  // separate settings): back under the point the press fired at less that
  // hysteresis instead. Under the intent point alone let a key pressed at a
  // lower firm point go at once, and it pressed again every rt_down of the
  // way down: one slow press typed 4 to 9 times (r6). The same for a firm
  // point on the intent point without Continuous, which reset there with no
  // hysteresis and chattered on a resting finger (r6). (Lowest point mode is
  // always Continuous, and its firm point is deeper.)
  const uint32_t rt_under =
      actuation && (actuation < point || (actuation == point && !continuous))
          ? (uint32_t)fired_at + 1u - hyst
          : point;

  if (st->speed.stored != st->seen) {
    st->seen = st->speed.stored;
    if (speed >= commit) {
      if (!st->run)
        st->run_us = now_us;
      st->run = (uint8_t)(st->run < 255 ? st->run + 1 : 255);
    } else {
      st->run = 0;
    }
  }
  // Over the limit on INTENT_RUN samples in a row and for confirm_us
  const bool confirmed =
      st->sure || (st->run >= INTENT_RUN && now_us - st->run_us >= confirm_us);
  st->fast = false;
  st->held_back = false;
  st->echo_held = false;

  switch (st->phase) {
  case INTENT_IDLE: {
    st->still = false;
    // Just back at the top after a let-go: a bounce is not a press
    const uint8_t need = soul_rebound_need(&st->rebound, distance, now_us);
    const bool firm_ok = actuation && distance >= actuation && distance >= need;
    // Echo Guard (2.11): a neighbour's strike is fresh and this key is only
    // following it: the first press waits for the echo depth
    const bool echo_ok = distance >= st->echo_min;
    if (firm_ok && echo_ok) {
      // The firm point: any press, however slow
      st->phase = INTENT_DOWN;
      st->extremum = distance;
      RT_EXT_SET(st);
      st->pressed = true;
      st->by_intent = false;
      st->repress = false;
      st->still = false;
      st->down_us = now_us;
    } else {
      // Held back by Echo Guard alone (Lowest point mode must not read the
      // stroke as a press it dropped, so it counts as held back)
      st->echo_held = firm_ok;
      st->held_back = firm_ok;
      if (distance > point / 2 && (st->run > 0 || st->sure)) {
        st->fast = true;
        st->held_back |= block;
        const bool early_ok = !block && distance >= point &&
                              distance >= need && confirmed;
        if (early_ok && (echo_ok || !SOUL_ECHO_EARLY)) {
          // A deliberate, fast press: fire at the intent point
          st->phase = INTENT_DOWN;
          st->extremum = distance;
          RT_EXT_SET(st);
          st->pressed = true;
          st->by_intent = true;
          st->repress = false;
          st->still = false;
          st->fast = false;
          st->down_us = now_us;
          st->held_back = st->echo_held = false;
        } else if (early_ok) {
          st->held_back = st->echo_held = true;
        }
      }
    }
    break;
  }

  case INTENT_DOWN:
    if (distance > st->extremum)
      st->extremum = distance;
    if (SOUL_REBOUND && st->adc > st->ext_adc)
      RT_EXT_SET(st);
    if (distance <= floor_ || reset_down) {
      st->phase = INTENT_IDLE;
      st->pressed = false;
      soul_rebound_arm(&st->rebound, distance, now_us);
    } else if (((rt_down && distance < rt_under) ||
                soul_letgo(st->extremum, distance,
                          rt_down ? (uint32_t)rt_up + 1 : lift, speed,
                          rt_down ? 0
                          : k->flags & SOUL_KEY_LIFT && commit > LP_LIFT_SPEED * 16
                              ? LP_LIFT_SPEED * 16
                              : commit,
                          now_us - st->down_us >= SOUL_HOLD_US)) &&
               (!rt_down || rt_moved(st, true))) {
      // Rapid Trigger: let go as soon as the key has risen more than rt_up
      // (as libhmk does). Without it, a quick lift: let go now. A slow,
      // steady rise does not get here, so a held key stays held. Once the
      // press is a hold, the hold guard (soul_letgo) wants a real let-go.
      // With Rapid Trigger, back under the intent (lowest) point is a let-go
      // too, held or not: a shallow hold in Lowest point mode cannot rise
      // the hold guard's 0.25 mm, and the finger resting lightly on the key
      // must not keep it down (W kept walking, 2.10). LIFTED re-presses only
      // after rt_down more, so noise there does not chatter.
      st->phase = INTENT_LIFTED;
      st->extremum = distance;
      RT_EXT_SET(st);
      st->pressed = false;
      st->still = false;
      soul_rebound_arm(&st->rebound, distance, now_us);
    } else if (!rt_down && distance < rest_under &&
               speed < INTENT_STILL_SPEED && speed > -INTENT_STILL_SPEED) {
      // Without Rapid Trigger: back under the intent point and still for
      // INTENT_REARM_US is a let-go, held or not. A held key let go slowly
      // to a rest over the floor (point / 2) never got the quick lift the
      // hold guard wants, and stayed pressed for ever (2.17.8). A key still
      // at or over the intent point is a shallow hold and stays down.
      if (!st->still) {
        st->still = true;
        st->still_us = now_us;
      } else if (now_us - st->still_us >= INTENT_REARM_US) {
        st->phase = INTENT_LIFTED;
        st->extremum = distance;
        RT_EXT_SET(st);
        st->pressed = false;
        st->still = false;
        soul_rebound_arm(&st->rebound, distance, now_us);
      }
    } else {
      st->still = false;
    }
    break;

  case INTENT_LIFTED:
    if (distance < st->extremum)
      st->extremum = distance;
    if (SOUL_REBOUND && st->adc < st->ext_adc)
      RT_EXT_SET(st);
    // (tracks the turnaround of a key that was let go)
    const uint8_t need = soul_rebound_need(&st->rebound, distance, now_us);
    // (One unit under the point, not on it: a key rising past the point that
    // flickers by a unit there pressed again, round 8 R3)
    if (distance <= floor_ || (reset && distance + 1 < fired_at)) {
      st->phase = INTENT_IDLE;
    } else if ((rt_down
                    ? distance > st->extremum + rt_down && rt_moved(st, false)
                    : distance >= st->extremum + lift) &&
               distance >= need) {
      // Pushed back down after a lift: press again, Rapid Trigger style.
      // Not an early fire (soul_early_fire), but `by_intent` stays: it
      // picks the reset point, and clearing it would let a re-pressed key
      // without Continuous reset under the firm point while still held.
      st->phase = INTENT_DOWN;
      st->extremum = distance;
      RT_EXT_SET(st);
      st->pressed = true;
      st->repress = true;
      st->still = false;
      st->down_us = now_us;
    } else if (distance < rest_under && speed < INTENT_STILL_SPEED &&
               speed > -INTENT_STILL_SPEED) {
      // Back under the intent point (or a firm point under it) and still: the
      // key is at rest, even if it rests a little lower than before. Ready
      // for a fresh press. (Under the intent point but over a firm point
      // under it, that fresh press came at once: a finger held still after
      // a let-go pressed the key again every 100 ms, r6.)
      if (!st->still) {
        st->still = true;
        st->still_us = now_us;
      } else if (now_us - st->still_us >= INTENT_REARM_US) {
        st->phase = INTENT_IDLE;
        st->still = false;
      }
    } else {
      st->still = false;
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
  // Time left is only believed if it is within one guard window: the clock
  // is 32-bit microseconds and wraps every 71.6 min
  const uint32_t left = b->until_us - now_us;
  b->active = left != 0 && left <= SOUL_BUMP_US;
  if (!b->active)
    b->until_us = now_us;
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
  }
}

//--------------------------------------------------------------------+
// Neighbour shadow
//--------------------------------------------------------------------+

// Are two keys neighbours (positions in quarter keys)? Caps touching in the
// same row (a gap of at most a quarter key, for split blocks), or
// overlapping in the row above or below. *dist2 = squared distance between
// the centres, in quarter keys, for "nearest first".
// With `reach` (quarter keys, Echo Guard's table) a key in the row above or
// below counts when the centres are at most that far apart sideways instead.
static bool soul_nb_pair(uint32_t xa, uint32_t wa, uint32_t ra, uint32_t xb,
                         uint32_t wb, uint32_t rb, uint32_t reach,
                         uint32_t *dist2) {
  if (!wa || !wb)
    return false;
  const uint32_t dr = ra > rb ? ra - rb : rb - ra;
  if (dr > 1)
    return false;
  const int32_t lo = (int32_t)(xa > xb ? xa : xb);
  const int32_t hi = (int32_t)(xa + wa < xb + wb ? xa + wa : xb + wb);
  const int32_t gap = lo - hi; // > 0: gap, < 0: overlap
  // Centres x2, so half quarters stay whole
  const int32_t dx = (int32_t)(2 * xa + wa) - (int32_t)(2 * xb + wb);
  if (dr == 0 ? gap > 1
              : reach ? (dx < 0 ? -dx : dx) > 2 * (int32_t)reach : gap >= 0)
    return false;
  const int32_t dy = 8 * (int32_t)dr;
  *dist2 = (uint32_t)(dx * dx + dy * dy);
  return true;
}

KP_COLD uint32_t soul_nb_build(soul_nb_t *nb, uint32_t n, const uint8_t *x4,
                               const uint8_t *w4, const uint8_t *row,
                               uint32_t stride) {
  return soul_nb_build_reach(nb, n, x4, w4, row, stride, 0);
}

KP_COLD uint32_t soul_nb_build_reach(soul_nb_t *nb, uint32_t n,
                                     const uint8_t *x4, const uint8_t *w4,
                                     const uint8_t *row, uint32_t stride,
                                     uint32_t reach) {
  if (n > SOUL_NB_NONE)
    n = SOUL_NB_NONE;
  memset(nb, SOUL_NB_NONE, n * sizeof(soul_nb_t));
  // Each key's nearest SOUL_NB_MAX neighbours (as near: lower number first)
  for (uint32_t a = 0; a < n; a++) {
    uint32_t dist[SOUL_NB_MAX];
    uint32_t used = 0;
    for (uint32_t b = 0; b < n; b++) {
      uint32_t d;
      if (b == a ||
          !soul_nb_pair(x4[a * stride], w4[a * stride], row[a * stride],
                        x4[b * stride], w4[b * stride], row[b * stride],
                        reach, &d))
        continue;
      uint32_t at = used;
      while (at > 0 && dist[at - 1] > d)
        at--;
      if (at >= SOUL_NB_MAX)
        continue;
      for (uint32_t j = (used < SOUL_NB_MAX ? used : SOUL_NB_MAX - 1); j > at; j--) {
        dist[j] = dist[j - 1];
        nb[a][j] = nb[a][j - 1];
      }
      dist[at] = d;
      nb[a][at] = (uint8_t)b;
      if (used < SOUL_NB_MAX)
        used++;
    }
  }
  // A pair only when each is among the other's nearest, so the table always
  // goes both ways (a key moving fast looks at its own list)
  uint32_t with = 0;
  for (uint32_t a = 0; a < n; a++) {
    uint32_t keep = 0;
    for (uint32_t j = 0; j < SOUL_NB_MAX && nb[a][j] != SOUL_NB_NONE; j++) {
      const uint32_t b = nb[a][j];
      bool back = false;
      for (uint32_t m = 0; m < SOUL_NB_MAX; m++)
        back |= nb[b][m] == a;
      if (back)
        nb[a][keep++] = (uint8_t)b;
    }
    with += keep > 0;
    // (pairs dropped here are still read as "back" by later keys: they were
    // dropped on both sides, since each side checks the other's full list)
    for (uint32_t j = keep; j < SOUL_NB_MAX; j++)
      nb[a][j] = SOUL_NB_NONE;
  }
  return with;
}

bool soul_shadow_rule(uint8_t dk, int32_t vk, uint8_t dn, int32_t vn) {
  const int32_t own = vk > SOUL_SHADOW_FLOOR ? vk : SOUL_SHADOW_FLOOR;
  return vn >= SOUL_SHADOW_RATIO * own &&
         (int32_t)dn >= SOUL_SHADOW_RATIO * (int32_t)dk + SOUL_SHADOW_MARGIN;
}

void soul_shadow_begin(soul_shadow_t *sh, const soul_nb_t *nb, uint32_t n,
                       soul_shadow_exempt_t exempt, uint32_t now_us) {
  sh->t_prev = sh->t_now;
  sh->t_now = now_us;
  memset(sh->on, 0, sizeof(sh->on));
  if (!nb)
    return;
  if (n > SOUL_NUM_KEYS)
    n = SOUL_NUM_KEYS;
  // Only a key that is itself moving down fast and past the noise can
  // shadow its neighbours: nothing to do while no key moves
  for (uint32_t m = 0; m < n; m++) {
    const int32_t vm = sh->v[m];
    if (vm < SOUL_SHADOW_RATIO * SOUL_SHADOW_FLOOR ||
        sh->d[m] < SOUL_SHADOW_MARGIN)
      continue;
    for (uint32_t j = 0; j < SOUL_NB_MAX; j++) {
      const uint32_t k = nb[m][j];
      if (k >= n)
        break;
      if (soul_shadowed(sh, k) || !soul_shadow_rule(sh->d[k], sh->v[k], sh->d[m], vm))
        continue;
      if (exempt && exempt((uint8_t)k, (uint8_t)m))
        continue;
      sh->on[k / 8] |= (uint8_t)(1u << (k % 8));
    }
  }
}

void soul_shadow_note(soul_shadow_t *sh, uint32_t key, uint8_t raw,
                      int32_t speed) {
  if (key >= SOUL_NUM_KEYS)
    return;
  if (speed == SOUL_SPEED_UNKNOWN) {
    // No speed tracker on this key: the change since the last scan,
    // smoothed over two scans
    const uint32_t dt = sh->t_now - sh->t_prev;
    const int32_t inst =
        dt && dt < 100000u
            ? (int32_t)(((int32_t)raw - (int32_t)sh->d[key]) * 16000 / (int32_t)dt)
            : 0;
    speed = (sh->v[key] + inst) / 2;
  }
  sh->d[key] = raw;
  sh->v[key] = (int16_t)(speed > INT16_MAX ? INT16_MAX
                                           : speed < INT16_MIN ? INT16_MIN : speed);
}

//--------------------------------------------------------------------+
// Echo Guard
//--------------------------------------------------------------------+

#define ECHO_SET(a, k) ((a)[(k) / 8] |= (uint8_t)(1u << ((k) % 8)))
#define ECHO_CLR(a, k) ((a)[(k) / 8] &= (uint8_t) ~(1u << ((k) % 8)))

void soul_echo_reset(soul_echo_t *e) { memset(e, 0, sizeof(*e)); }

// Microseconds since a time kept in 1.024 ms ticks
static inline uint32_t echo_age(uint16_t t, uint32_t now_us) {
  return (uint32_t)(uint16_t)((uint16_t)(now_us >> 10) - t) << 10;
}
#define ECHO_NOW(now_us) ((uint16_t)((now_us) >> 10))

void soul_echo_note(soul_echo_t *e, uint32_t key, uint8_t raw, int32_t speed,
                    uint32_t now_us) {
  if (key >= SOUL_NUM_KEYS)
    return;
  if (SOUL_ECHO_BIT(e->fresh, key) &&
      echo_age(e->strike_ms[key], now_us) >= SOUL_ECHO_US)
    ECHO_CLR(e->fresh, key);
  if (speed >= SOUL_ECHO_STRIKE_SPEED)
    e->fast_ms[key] = ECHO_NOW(now_us);
  if (raw < SOUL_ECHO_STRIKE_D || speed <= -SOUL_ECHO_STRIKE_SPEED) {
    // Back at the top, or on its way up: the next strike is a new one
    ECHO_CLR(e->striking, key);
  } else if (!SOUL_ECHO_BIT(e->striking, key)) {
    if (speed >= SOUL_ECHO_STRIKE_SPEED) {
      ECHO_SET(e->striking, key);
      ECHO_SET(e->fresh, key);
      e->strike_ms[key] = ECHO_NOW(now_us);
      e->peak[key] = (int16_t)(speed > INT16_MAX ? INT16_MAX : speed);
    }
  } else if (SOUL_ECHO_BIT(e->fresh, key) && speed > e->peak[key]) {
    e->peak[key] = (int16_t)(speed > INT16_MAX ? INT16_MAX : speed);
  }
}

uint8_t soul_echo_need(soul_echo_t *e, const soul_shadow_t *sh,
                       const soul_nb_t *nb, uint32_t n,
                       soul_shadow_exempt_t exempt, uint32_t key, uint8_t firm,
                       bool pressed, uint32_t now_us) {
  if (!nb || pressed || key >= n || key >= SOUL_NUM_KEYS)
    return 0;
  const uint8_t depth = soul_echo_depth(e, key);
  if (depth <= firm)
    return 0;
#if SOUL_ECHO_STICKY
  // Held back once in this stroke: it stays held until it is pressed through
  // or back at the top
  if (SOUL_ECHO_BIT(e->held, key))
    return depth;
#endif
  const uint8_t dk = sh->d[key];
  const int32_t vk = sh->v[key] > 0 ? sh->v[key] : 0;
  for (uint32_t j = 0; j < SOUL_NB_MAX; j++) {
    const uint32_t m = nb[key][j];
    if (m >= n)
      break;
    if (!SOUL_ECHO_BIT(e->fresh, m) ||
        echo_age(e->strike_ms[m], now_us) >= SOUL_ECHO_US)
      continue;
#if SOUL_ECHO_LAG_US
    // The neighbour has stopped (bottomed out or held) for longer than a
    // finger's echo lags behind it: what moves now moves by itself
    if (echo_age(e->fast_ms[m], now_us) > SOUL_ECHO_LAG_US)
      continue;
#endif
    // The neighbour is the deeper one, and this key is only following it
    if (sh->d[m] <= dk || vk * SOUL_ECHO_WEAK > e->peak[m])
      continue;
    if (exempt && exempt((uint8_t)key, (uint8_t)m))
      continue;
    return depth;
  }
  return 0;
}

void soul_echo_after(soul_echo_t *e, uint32_t key, bool fired, bool active,
                     bool held, uint8_t raw, uint32_t now_us) {
  if (key >= SOUL_NUM_KEYS)
    return;
  if (held && !SOUL_ECHO_BIT(e->held, key)) {
    ECHO_SET(e->held, key);
    e->caught++;
  }
  if (fired) {
    if (SOUL_ECHO_BIT(e->held, key)) {
      // Held back, then pressed on through the echo depth
      ECHO_CLR(e->held, key);
      e->passed++;
    } else if (!active && SOUL_ECHO_BIT(e->retry, key) &&
               echo_age(e->held_ms[key], now_us) <= SOUL_ECHO_RETRY_US) {
      // Held back, let go, and pressed again soon with no neighbour
      // striking: perhaps it was meant. Only counted (shown in the app):
      // learning from it made every movement key looser in the benchmark,
      // because a real press of A often follows an echo on A
      e->retries++;
    }
    ECHO_CLR(e->retry, key);
    if (active)
      ECHO_SET(e->echoed, key);
    else
      ECHO_CLR(e->echoed, key);
  } else if (raw < SOUL_ECHO_STRIKE_D && SOUL_ECHO_BIT(e->held, key)) {
    // A stroke it held back is over, never pressed
    ECHO_CLR(e->held, key);
    ECHO_SET(e->retry, key);
    e->held_ms[key] = ECHO_NOW(now_us);
  }
  // Too old for the missed-it key (also keeps the clock wrapping from
  // making an old one look new)
  if (SOUL_ECHO_BIT(e->retry, key) &&
      echo_age(e->held_ms[key], now_us) > SOUL_ECHO_MISSED_US)
    ECHO_CLR(e->retry, key);
}

bool soul_echo_misclick(soul_echo_t *e, uint32_t key) {
  if (key >= SOUL_NUM_KEYS || !SOUL_ECHO_BIT(e->echoed, key))
    return false;
  ECHO_CLR(e->echoed, key);
  const uint32_t d = (uint32_t)soul_echo_depth(e, key) + SOUL_ECHO_STEP;
  e->depth[key] =
      (uint8_t)(d < SOUL_ECHO_DEPTH_MAX ? d : SOUL_ECHO_DEPTH_MAX);
  return true;
}

bool soul_echo_missed(soul_echo_t *e, uint32_t key) {
  if (key >= SOUL_NUM_KEYS || !SOUL_ECHO_BIT(e->retry, key))
    return false;
  ECHO_CLR(e->retry, key);
  const uint8_t d = soul_echo_depth(e, key);
  e->depth[key] = (uint8_t)(d - SOUL_ECHO_STEP > SOUL_ECHO_DEPTH_MIN
                                ? d - SOUL_ECHO_STEP
                                : SOUL_ECHO_DEPTH_MIN);
  return true;
}

//--------------------------------------------------------------------+
// Per-key sensor noise
//--------------------------------------------------------------------+

void soul_noise_reset(soul_noise_t *z) {
  memset(z, 0, sizeof(*z));
  z->lo = z->p_lo = 0xFFFF;
}

// The pending readings into the measurement (while it has room)
static void soul_noise_merge(soul_noise_t *z) {
  if (z->p_n && (uint32_t)z->n + z->p_n <= 0xFFFF) {
    z->n = (uint16_t)(z->n + z->p_n);
    z->sum += z->p_sum;
    z->sum_sq += z->p_sum_sq;
    if (z->p_lo < z->lo)
      z->lo = z->p_lo;
    if (z->p_hi > z->hi)
      z->hi = z->p_hi;
  } else if (z->p_n) {
    z->n = 0xFFFF; // full: the measurement is over
  }
  z->p_n = 0;
  z->p_sum = 0;
  z->p_sum_sq = 0;
  z->p_lo = 0xFFFF;
  z->p_hi = 0;
  z->p_open = false;
}

static void soul_noise_add(soul_noise_t *z, uint16_t adc);

void soul_noise_feed(soul_noise_t *z, uint16_t adc, uint8_t raw, bool pressed,
                     uint32_t now_us) {
  soul_noise_feed_ex(z, adc, raw, pressed, now_us, true);
}

void soul_noise_feed_ex(soul_noise_t *z, uint16_t adc, uint8_t raw,
                        bool pressed, uint32_t now_us, bool sample) {
  const uint16_t ms = (uint16_t)(now_us >> 10);
  const uint16_t settle = (uint16_t)(SOUL_NOISE_SETTLE_US >> 10);
  // The deepest movement that went back to rest without pressing the key
  if (pressed) {
    z->pressed_now = true;
  } else if (raw <= SOUL_NOISE_REST) {
    if (!z->pressed_now && z->cur > z->deep)
      z->deep = z->cur;
    z->cur = raw;
    z->pressed_now = false;
  } else if (raw > z->cur) {
    z->cur = raw;
  }
  if (pressed || raw > SOUL_NOISE_IDLE_MAX) {
    // A stroke: the readings just before it were its start, not noise
    z->busy_ms = ms;
    z->p_n = 0;
    z->p_sum = 0;
    z->p_sum_sq = 0;
    z->p_lo = 0xFFFF;
    z->p_hi = 0;
    z->p_open = false;
    return;
  }
  // Settled after the last stroke (about 50 ms, in 1.024 ms ticks)
  if ((uint16_t)(ms - z->busy_ms) < settle || z->n == 0xFFFF)
    return;
  // The pending readings start and go in on every call, sampled or not, so
  // they go in at the same times as with every reading sampled
  if (!z->p_open) {
    z->p_open = true;
    z->p_ms = ms;
  }
  if (sample)
    soul_noise_add(z, adc);
  // No stroke for a whole settle time after these: they were idle
  if ((uint16_t)(ms - z->p_ms) >= settle || z->p_n == 0xFFFF)
    soul_noise_merge(z);
}

// One idle reading into the pending ones
static void soul_noise_add(soul_noise_t *z, uint16_t adc) {
  if (!z->n && !z->p_n)
    z->ref = adc;
  int32_t d = (int32_t)adc - (int32_t)z->ref;
  // A reading 255 counts from the first is no longer noise: capped so the
  // sums cannot overflow
  if (d > 255)
    d = 255;
  else if (d < -255)
    d = -255;
  if (adc < z->p_lo)
    z->p_lo = adc;
  if (adc > z->p_hi)
    z->p_hi = adc;
  z->p_n++;
  z->p_sum += d;
  z->p_sum_sq += (uint32_t)(d * d);
}

uint8_t soul_noise_p2p(const soul_noise_t *z) {
  if (!z->n || z->hi < z->lo)
    return 0;
  const uint32_t p = (uint32_t)(z->hi - z->lo);
  return (uint8_t)(p > 255 ? 255 : p);
}

static uint32_t isqrt(uint32_t v);

uint8_t soul_noise_sd10(const soul_noise_t *z) {
  if (z->n < 2)
    return 0;
  // Variance x100 = (n * sum_sq - sum^2) * 100 / n^2
  const int64_t n = z->n;
  const int64_t num = n * (int64_t)z->sum_sq - (int64_t)z->sum * z->sum;
  if (num <= 0)
    return 0;
  // Its root, up to 255, bit by bit: no 64-bit division (0.7 KB of code)
  uint32_t sd = 0;
  for (uint32_t bit = 128; bit; bit >>= 1) {
    const uint32_t s = sd | bit;
    if ((uint64_t)(s * s) * (uint64_t)(n * n) <= (uint64_t)num * 100u)
      sd = s;
  }
  return (uint8_t)sd;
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
// A sensor does not rest deeper than this (about 1.2 mm): a key still deeper
// is a finger hovering after a Rapid Trigger let-go, not the rest level (r6:
// the hover became the rest level and the finger's movement there was
// learned as sensor wobble, so Auto optimise made the key much less
// sensitive). A sensor resting at 50 is still learned.
#define KP_REST_LEVEL_MAX 80

void kp_init(key_print_t *kp) {
  memset(kp, 0, sizeof(*kp));
  for (uint8_t i = 0; i < SOUL_NUM_PAIRS; i++) {
    kp->pairs[i].a = kp->pairs[i].b = 255;
    kp->pairs[i].last_to = 255;
    kp->pairs[i].pending = kp->pairs[i].gap_from = 255;
  }
}

KP_SMALL KP_COLD void kp_start(key_print_t *kp, uint32_t now_us) {
  kp_pair_t pairs[SOUL_NUM_PAIRS];
  memcpy(pairs, kp->pairs, sizeof(pairs));
  kp_init(kp);
  for (uint8_t i = 0; i < SOUL_NUM_PAIRS; i++) {
    kp->pairs[i].a = pairs[i].a;
    kp->pairs[i].b = pairs[i].b;
  }
  kp->running = true;
  kp->started_us = now_us;
  kp->clock_us = now_us;
}

void kp_tick(key_print_t *kp, uint32_t now_us) {
  const uint32_t dt = now_us - kp->clock_us;
  kp->clock_us = now_us;
  if ((int32_t)dt < 0)
    return; // earlier than the last tick (or a gap over 35 min): skip it
  if (!kp->running)
    return;
  kp->elapsed_ms += dt / 1000u;
  kp->elapsed_rem_us += dt % 1000u;
  if (kp->elapsed_rem_us >= 1000u) {
    kp->elapsed_ms++;
    kp->elapsed_rem_us -= 1000u;
  }
}

uint32_t kp_elapsed_s(const key_print_t *kp) {
  return kp->running ? kp->elapsed_ms / 1000u : 0;
}

// Start a stroke at the last travel fed in
static void kp_stroke_begin(kp_key_t *k, uint8_t distance, int32_t speed,
                            uint32_t now_us) {
  k->in_stroke = true;
  k->low = false;
  k->peak = distance;
  k->peak_down = speed > 0 ? speed : 0;
  k->peak_up = 0;
  k->stroke_start_us = now_us;
  k->trough = distance;
  k->moved_us = now_us;
}

// Count the stroke in progress, which ended at end_us
KP_SMALL static void kp_stroke_end(kp_key_t *k, uint32_t end_us) {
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
    k->sum_hold_ms += (end_us - k->stroke_start_us) / 1000u;
  }
}

KP_SMALL KP_COLD void kp_stop(key_print_t *kp) {
  if (!kp->running)
    return;
  kp->running = false;
  // A press that fired and was let go but is still on its way back up (the
  // reading eases back over tens of ms) counts: it is not cut from the end
  for (uint8_t i = 0; i < SOUL_KP_KEYS; i++) {
    kp_key_t *k = &kp->keys[i];
    if (k->in_stroke && k->stroke_fired && !kp->down[i])
      kp_stroke_end(k, kp->release_us[i]);
  }
}

KP_SMALL KP_COLD void kp_set_pair(key_print_t *kp, uint8_t slot, uint8_t a,
                                  uint8_t b) {
  if (slot >= SOUL_NUM_PAIRS)
    return;
  memset(&kp->pairs[slot], 0, sizeof(kp->pairs[slot]));
  kp->pairs[slot].a = a;
  kp->pairs[slot].b = b;
  kp->pairs[slot].last_to = 255;
  kp->pairs[slot].pending = kp->pairs[slot].gap_from = 255;
}

void kp_feed(key_print_t *kp, uint8_t key, uint8_t distance, uint32_t now_us) {
  if (!kp->running || key >= SOUL_KP_KEYS)
    return;
  kp_key_t *k = &kp->keys[key];
  const int32_t speed = soul_speed_feed(&k->speed, distance, now_us);
  if (!k->in_stroke && distance < k->rest_level)
    k->rest_level = distance;
  const uint8_t base = k->rest_level;
  const uint16_t gate = (uint16_t)(base + k->rest_wobble + KP_STROKE_MARGIN);

  if (!k->in_stroke) {
    const uint8_t rel = (uint8_t)(distance - base);
    if (distance >= gate) {
      // (With no speed down too: a reading that comes up over the gate and
      // stays there, as when the matrix has a key's rest wrong, starts one
      // that settles as rest movement)
      kp_stroke_begin(k, distance, speed, now_us);
    } else if (rel > KP_WOBBLE_MAX) {
      k->low = false;
    } else if (!k->low) {
      k->low = true;
      k->low_us = now_us;
    } else if (now_us - k->low_us >= KP_WOBBLE_US && rel > k->rest_wobble &&
               speed < 16 && speed > -16) {
      // Slow movement near the top, after the key has stayed near the top for
      // a while: the key's own wobble or a resting finger. (A slow press
      // passes through here too fast to count, and at most KP_WOBBLE_MAX
      // can ever be taken as wobble.)
      k->rest_wobble = rel;
    }
    return;
  }

  if (distance > k->peak) {
    k->peak = distance;
    k->trough = distance;
    k->moved_us = now_us;
  } else if (distance < k->trough) {
    k->trough = distance;
    k->moved_us = now_us;
  }
  if (speed > k->peak_down)
    k->peak_down = speed;
  if (speed < k->peak_up)
    k->peak_up = speed;

  if (kp->down[key])
    return; // a stroke lasts while the key is held, however shallow

  const uint8_t depth = (uint8_t)(k->peak > base ? k->peak - base : 0);
  if (distance < gate) {
    const uint8_t was = k->rest_wobble;
    if (!k->stroke_fired && depth <= KP_REST_MOVE_MAX &&
        depth <= was + 2 * KP_REST_MARGIN) {
      // A shallow movement that never fired: the wobble steps towards it.
      // Within KP_REST_MARGIN of the wobble, or no deeper than KP_REST_FLOOR,
      // it is rest movement, not a stroke
      if (depth > was)
        k->rest_wobble = (uint8_t)(depth - was > KP_WOBBLE_STEP ? was + KP_WOBBLE_STEP
                                                                : depth);
      if (depth <= was + KP_REST_MARGIN || depth <= KP_REST_FLOOR) {
        k->in_stroke = false;
        return;
      }
    }
    // Stroke over (a key still pressed under the gate, as a shallow Intent
    // Trigger or Ultra Click press can be, ends when it lets go)
    kp_stroke_end(k, now_us);
  } else if (now_us - k->moved_us >= KP_REST_STILL_US &&
             k->trough <= KP_REST_LEVEL_MAX) {
    // Settled above the gate: that is where the key rests now. A press that
    // fired is a stroke all the same; a movement that never fired is not one.
    if (k->stroke_fired)
      kp_stroke_end(k, k->moved_us);
    k->in_stroke = false;
    k->stroke_fired = false;
    k->stroke_intent = false;
    k->rest_level = k->trough;
  }
}

static void kp_pair_event(key_print_t *kp, kp_pair_t *p, uint8_t key,
                          uint8_t other, bool pressed, uint32_t now_us) {
  if (pressed) {
    if (kp->down[other]) {
      // Pressed the new direction before letting go of the old one
      p->pending = key;
    } else if (p->gap_from == other &&
               now_us - kp->release_us[other] < KP_PAIR_WINDOW_US) {
      const uint32_t gap_ms = (now_us - kp->release_us[other]) / 1000u;
      p->changes++;
      p->sum_gap_ms += gap_ms;
      p->last_ms = (int16_t)gap_ms; // under the 250 ms window
      p->last_to = key;
    }
    // A neutral interval belongs to this pair alone. Other pairs may
    // still need the same release timestamp.
    p->gap_from = 255;
  } else {
    if (!kp->down[other])
      p->gap_from = key;
    if (p->pending == other) {
      // The old direction was let go while the new one was already down
      const uint32_t both_ms = (now_us - kp->press_us[other]) / 1000u;
      p->changes++;
      p->overlaps++;
      p->sum_overlap_ms += both_ms;
      p->last_ms = (int16_t)-(int32_t)(both_ms > 32767u ? 32767u : both_ms);
      p->last_to = other;
      p->pending = 255;
    } else if (p->pending == key) {
      // The new key went up first: not a change of direction
      p->pending = 255;
    }
  }
}

KP_SMALL void kp_logical(key_print_t *kp, uint8_t key, bool pressed,
                         bool by_intent, uint32_t now_us) {
  if (key >= SOUL_KP_KEYS)
    return;
  if (kp->running && pressed) {
    kp_key_t *k = &kp->keys[key];
    if (k->in_stroke && k->stroke_fired && !kp->down[key])
      // Pressed again before the last press got back under the gate (or
      // settled): that one ended when it was let go
      kp_stroke_end(k, kp->release_us[key]);
    if (!k->in_stroke && k->speed.count) {
      // A press that fired before the travel reached the stroke gate (Ultra
      // Click or Lowest point can fire under it): it is a stroke all the same
      const uint8_t last =
          k->speed.d[(k->speed.head + SOUL_SPEED_WINDOW - 1) % SOUL_SPEED_WINDOW];
      kp_stroke_begin(k, last, k->speed.last, now_us);
    }
    k->stroke_fired = true;
  }
  if (kp->running && pressed && by_intent) {
    kp_key_t *k = &kp->keys[key];
    if (k->intent_fires < 0xFFFF)
      k->intent_fires++;
    k->stroke_intent = true;
  }
  if (kp->running) {
    for (uint8_t i = 0; i < SOUL_NUM_PAIRS; i++) {
      kp_pair_t *p = &kp->pairs[i];
      if (p->a == key && p->b < SOUL_KP_KEYS)
        kp_pair_event(kp, p, key, p->b, pressed, now_us);
      else if (p->b == key && p->a < SOUL_KP_KEYS)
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

KP_SMALL KP_COLD void kp_summary(const key_print_t *kp, uint8_t key,
                                 kp_summary_t *out) {
  memset(out, 0, sizeof(*out));
  if (key >= SOUL_KP_KEYS)
    return;
  const kp_key_t *k = &kp->keys[key];
  out->strokes = k->strokes;
  out->rest_wobble = (uint8_t)MIN255((uint32_t)k->rest_level + k->rest_wobble);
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
  if (key >= SOUL_KP_KEYS)
    return;
  const kp_key_t *k = &kp->keys[key];
  out->count = k->unfired;
  out->deepest = k->unfired_max;
  out->average = (uint8_t)(k->unfired ? MIN255(k->sum_unfired / k->unfired) : 0u);
}

uint8_t kp_pair_socd(const kp_pair_t *p) {
  if (p->a >= SOUL_KP_KEYS || p->b >= SOUL_KP_KEYS ||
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

KP_SMALL KP_COLD bool kp_suggest(const key_print_t *kp, uint8_t key,
                                 kp_suggestion_t *out) {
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
  if (key >= SOUL_KP_KEYS || kp->keys[key].strokes < KP_MIN_STROKES)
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
  // If you let go faster than you press, release a little sooner too. The
  // let-go is never asked to wait for more than the Soul default's
  // (KP_RT_UP_MAX): a bigger one only lets go of the old key later on every
  // counter-strafe (round 5 bench: +0.6 ms at the median), and the hold guard
  // (soul_letgo), not the let-go distance, is what keeps a held key from
  // chattering.
  out->rt_up = out->rt_down;
  if (s.up_speed > s.down_speed)
    out->rt_up = (uint8_t)CLAMP(rt * 3 / 4, 4, 36);
  if (out->rt_up > KP_RT_UP_MAX)
    out->rt_up = KP_RT_UP_MAX;

  // Intent Trigger: fire on anything at least half as fast as your usual
  // press, but never ask for a faster press than the Soul default
  // (KP_IT_SPEED_MAX): "half the average" left the slower half of your
  // counter-strafe presses missing Intent Trigger, so they fell back to the
  // firm point (round 5 bench: median switch 1.3 -> 1.9 ms FAST, 1.9 -> 3.9
  // AVG, 3.2 -> 6.4 SLOPPY over Soul defaults). Never below KP_IT_SPEED_MIN so
  // a resting finger cannot do it.
  const int32_t half_speed = CLAMP(s.down_speed / 2, KP_IT_SPEED_MIN, 60);
  out->it_speed = (uint8_t)(half_speed < KP_IT_SPEED_MAX ? half_speed : KP_IT_SPEED_MAX);
  out->it_point = (uint8_t)CLAMP(s.rest_wobble + 6, 6, 40);
  out->it_lift = out->rt_up;

  // Learned together with Intent Trigger: if more than one in five intent
  // fires stayed shallow, the key fired on movements you did not mean, so ask
  // for a faster press and a slightly deeper point
  const kp_key_t *k = &kp->keys[key];
  const bool noisy = k->intent_fires >= 5 && k->shallow_fires * 5u > k->intent_fires;
  if (noisy) {
    // (from half your usual press, as before round 5: it fired on presses you
    // did not mean, so the cap above does not apply)
    out->it_speed = (uint8_t)CLAMP(half_speed * 3 / 2 + 1, 2, 60);
    out->it_point = (uint8_t)CLAMP(out->it_point + 4, 6, 40);
    out->flags |= KP_SUGGEST_INTENT_STRICTER;
  }
  // Ultra Click fixes the point at 0.10 mm: only for a key that sits still
  // at rest and is not firing by accident
  if (!noisy && s.rest_wobble + 2 <= soul_points.ultra)
    out->flags |= KP_SUGGEST_ULTRA_OK;

  // Dead zones. Top: just over the wobble of a resting finger, so it reads 0
  // and can never look like a press; always below the points that fire (and
  // below 0.10 mm when Ultra Click suits the key).
  int32_t top = s.rest_wobble + 1;
  if (out->flags & KP_SUGGEST_ULTRA_OK && top > soul_points.ultra - 1)
    top = soul_points.ultra - 1;
  // Kept KP_TOP_GAP clear of the intent point (it only bites at the clamps:
  // the point is the wobble + 6)
  if (top > out->it_point - KP_TOP_GAP)
    top = out->it_point - KP_TOP_GAP;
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

static const uint8_t lp_ladder_limit[LP_SPEED_STEPS] = {4, 5, 6, 7, 8,
                                                        8, 10, 10, 12};
// In 0.5 ms (each minus 20 us of slack for clock jitter, like
// INTENT_CONFIRM_US)
static const uint8_t lp_ladder_confirm[LP_SPEED_STEPS] = {1, 1, 1, 1, 1,
                                                          2, 2, 3, 3};

static uint32_t lp_step(const lp_learned_t *l) {
  return l->speed > LP_SPEED_MAX ? LP_SPEED_MAX : l->speed;
}

uint8_t lp_speed_limit(const lp_learned_t *l) {
  return lp_ladder_limit[lp_step(l)];
}

uint32_t lp_confirm_us(const lp_learned_t *l) {
  return lp_ladder_confirm[lp_step(l)] * 500u - (500u - INTENT_CONFIRM_US);
}

uint8_t lp_step_from_limit(uint8_t limit) {
  if (limit <= lp_ladder_limit[0])
    return 0;
  if (limit >= lp_ladder_limit[LP_SPEED_MAX])
    return LP_SPEED_MAX;
  // The first step with that limit, or the last one under it
  uint8_t step = 0;
  for (uint8_t i = 0; i < LP_SPEED_STEPS; i++) {
    if (lp_ladder_limit[i] == limit)
      return i;
    if (lp_ladder_limit[i] < limit)
      step = i;
  }
  return step;
}

uint8_t lp_point(const lp_learned_t *l) {
  const uint32_t rest = l->rest > LP_REST_MAX ? LP_REST_MAX : l->rest;
  return (uint8_t)(rest + 2 > soul_points.ultra ? rest + 2 : soul_points.ultra);
}

// The firm point a key plays with: the learned one, always a little past the
// lowest point. (Up to 2.09 it never went past the key's own actuation point;
// with a low actuation, as Auto optimise can write, the firm point could then
// never tighten and resting-finger sinks kept firing.)
static uint32_t lp_firm(const lp_learned_t *l, const lp_key_t *k,
                        uint32_t point) {
  uint32_t f = CLAMP(l->firm, LP_FIRM_MIN, LP_FIRM_MAX);
  // 4.0: and LP_SINK_GAP over the deepest movement the key has seen that was
  // no press, without waiting for one of those to fire it first
  if (k && k->more.ev[LP_K_FIRM]) {
    uint32_t seen = k->more.ev[LP_K_FIRM] + (uint32_t)LP_SINK_GAP;
    // (only up to where the firm point starts: past that it takes a
    // misclick, as it always did, or every light tap under 0.8 mm is lost
    // to a key that was brushed once)
    if (seen > LP_FIRM_DEFAULT)
      seen = LP_FIRM_DEFAULT;
    if (f < seen)
      f = seen;
  }
  if (f < point + 2)
    f = point + 2;
  return f > 255 ? 255 : f;
}

// The top dead zone a learning key plays with: the learned rest movement
// (under `point`), or the user's own zone if that is larger
static uint32_t lp_top(const soul_key_t *user, const lp_learned_t *l,
                       uint32_t point) {
  uint32_t top = l->rest < point ? l->rest : point - 1;
  if (user->top_dz > top)
    top = user->top_dz > 253 ? 253 : user->top_dz;
  return top;
}

void lp_effective_key(const soul_key_t *user, const lp_learned_t *l,
                      const lp_key_t *k, soul_key_t *out, uint8_t *firm) {
  uint32_t point = lp_point(l);
  *out = *user;
  // (the flags other parts keep on the key stay; the press mode is Intent)
  out->flags = (uint8_t)((user->flags & (uint8_t)~SOUL_KEY_ULTRA) | SOUL_KEY_INTENT |
                         (k && LP_LIFT_SPEED ? SOUL_KEY_LIFT : 0));
  out->it_speed = lp_speed_limit(l);
  // Top dead zone: the learned rest movement, or the user's own zone if that
  // is larger (the lowest point then sits just past it)
  const uint32_t top = lp_top(user, l, point);
  if (point <= top)
    point = top + 1;
  out->top_dz = (uint8_t)top;
  out->it_point = (uint8_t)point;
  // (the lift lets go at that rise, Rapid Trigger past it: one unit apart)
  const uint32_t lift = lp_rt(k, (uint8_t)((out->it_lift ? out->it_lift : 8) - 1)) + 1u;
  out->it_lift = (uint8_t)(lift < 255 ? lift : 255);
  *firm = (uint8_t)lp_firm(l, k, point);
  // Firm only: the intent point sits on the firm point, which is checked
  // first, so no press fires before it (the speed limit and the let-go stay
  // those of the strictest step)
  if (lp_firm_only(l))
    out->it_point = *firm;
}

void lp_effective(const soul_key_t *user, const lp_learned_t *l,
                  uint8_t actuation, soul_key_t *out, uint8_t *firm) {
  (void)actuation;
  lp_effective_key(user, l, NULL, out, firm);
}

uint8_t lp_plain(const soul_key_t *user, const lp_learned_t *l,
                 const lp_key_t *k, uint8_t own, soul_key_t *out) {
  *out = *user;
  const uint32_t top = lp_top(user, l, lp_point(l));
  const uint32_t firm = lp_firm(l, k, top);
  // Never deeper than the point its owner set. (A key set lower than the
  // learner goes keeps its own top dead zone where the learned one would
  // reach its point.)
  const uint32_t point = own < firm ? own : firm;
  if (top < point)
    out->top_dz = (uint8_t)top;
  return (uint8_t)point;
}

KP_SMALL uint8_t lp_trim_step(uint8_t speed, int32_t trim) {
  const int32_t learned = speed > LP_FIRM_ONLY ? LP_SPEED_MAX : speed;
  const int32_t top = learned > LP_SPEED_MAX ? learned : LP_SPEED_MAX;
  return (uint8_t)CLAMP(learned + trim, LP_SPEED_MIN, top);
}

void lp_reset_key_as(lp_key_t *k, lp_learned_t *l, bool reach) {
  memset(k, 0, sizeof(*k));
  k->base = reach ? LP_SPEED_DEFAULT + LP_REACH_STEPS : LP_SPEED_DEFAULT;
  const lp_learned_t def = LP_LEARNED_DEFAULT;
  *l = def;
  l->speed = k->base;
}

void lp_reset_key(lp_key_t *k, lp_learned_t *l) { lp_reset_key_as(k, l, false); }

KP_SMALL void lp_load(lp_key_t *k, const lp_more_t *m) {
  k->more = *m;
  // (not values this firmware writes: the key's own distances, nothing seen)
  if (m->rt < LP_RT_LOW || m->rt > LP_RT_MAX)
    k->more.rt = 0;
  if (m->ev[LP_K_SPEED] > LP_EV_SPEED_MAX || m->ev[LP_K_FIRM] > LP_FIRM_MAX ||
      m->ev[LP_K_RT] > LP_RT_MAX)
    memset(k->more.ev, 0, sizeof(k->more.ev));
  if (m->depth) {
    k->depth_x16 = (uint16_t)(m->depth * 16);
    k->depth_n = 4;
  }
}

// How far the let-go distance stays over a rise the pressed key has shown: a
// third of it, 1 to LP_RT_GAP. (A big bounce differs more from one press to
// the next than the 2 units a still finger and the sensor make. With the whole
// gap over those 2, a key set to 0.06 mm let go 0.3 to 0.6 ms later than it
// was set to, for nothing it had seen go wrong.)
static uint32_t lp_rt_gap(uint32_t ev) {
  return CLAMP(ev / 3, 1u, (uint32_t)LP_RT_GAP);
}

uint8_t lp_rt(const lp_key_t *k, uint8_t own) {
  if (!own || !k)
    return own;
  int32_t v = (int32_t)own + k->more.rt;
  // ... and over the bounce the key has seen, without waiting for one to let
  // it go first
  const int32_t ev = k->more.ev[LP_K_RT];
  if (ev && v < ev + (int32_t)lp_rt_gap((uint32_t)ev))
    v = ev + (int32_t)lp_rt_gap((uint32_t)ev);
  return (uint8_t)CLAMP(v, LP_RT_MIN, 255);
}

bool lp_clamp(lp_learned_t *l) {
  const lp_learned_t before = *l;
  // (firm only is kept; anything past it is an old or broken value)
  if (l->speed > LP_FIRM_ONLY)
    l->speed = LP_SPEED_MAX;
  l->firm = (uint8_t)CLAMP(l->firm, LP_FIRM_MIN, LP_FIRM_MAX);
  if (l->rest > LP_REST_MAX)
    l->rest = LP_REST_MAX;
  return memcmp(&before, l, sizeof(before)) != 0;
}

// The deepest a key's firm point is learned. (2.10: in Lowest point mode no
// longer the key's own actuation point, see lp_firm. 4.0: it is for a key
// outside that mode, which never plays deeper than its owner set it.)
static uint32_t lp_firm_most(const lp_key_t *k) {
  if (!k->cap || k->cap >= LP_FIRM_MAX)
    return LP_FIRM_MAX;
  return k->cap > LP_FIRM_MIN ? k->cap : LP_FIRM_MIN;
}

// Where the firm point stands for its next step: what was learned, or the
// key's own point where it plays at that
static uint32_t lp_firm_at(const lp_key_t *k, const lp_learned_t *l) {
  const uint32_t most = lp_firm_most(k);
  return l->firm < most ? l->firm : most;
}

static uint8_t lp_firm_down(uint8_t firm, uint8_t floor_) {
  return (uint8_t)(firm < floor_ + LP_FIRM_STEP ? floor_ : firm - LP_FIRM_STEP);
}

// Learn the key's rest movement, a small step at a time
static void lp_rest_toward(lp_learned_t *l, uint32_t to) {
  if (to > LP_REST_MAX)
    to = LP_REST_MAX;
  if (to <= l->rest)
    return;
  const uint32_t r = (uint32_t)l->rest + LP_REST_STEP;
  l->rest = (uint8_t)(to < r ? to : r);
}

static uint16_t lp_inc16(uint16_t v) { return (uint16_t)(v < 0xFFFF ? v + 1 : v); }

// Bit pairs in field order (speed, firm, rest): up, then down (LP_CHG_*)
uint8_t lp_changes(const lp_learned_t *before, const lp_learned_t *after) {
  const uint8_t *b = (const uint8_t *)before, *a = (const uint8_t *)after;
  uint8_t c = 0;
  for (uint32_t i = 0; i < sizeof(lp_learned_t); i++)
    c |= (uint8_t)((a[i] > b[i] ? 1u : a[i] < b[i] ? 2u : 0u) << (2 * i));
  return c;
}

// How careful a kind has become (lp_more_t.back)
static uint32_t lp_back(const lp_key_t *k, uint32_t kind) {
  return (k->more.back >> (2 * kind)) & 3u;
}

static void lp_back_set(lp_key_t *k, uint32_t kind, uint32_t back) {
  k->more.back = (uint8_t)((k->more.back & ~(3u << (2 * kind))) |
                           (back << (2 * kind)));
}

// A press that should have fired and did not: what spoke for a strict kind
// is forgotten
KP_SMALL static void lp_forgive(lp_key_t *k, uint32_t kind) {
  k->once &= (uint8_t)~(1u << kind);
  k->probe[kind] = 0;
  k->more.ev[kind] = 0;
  lp_back_set(k, kind, 0);
}

// What the key did that was no press: no step lower goes past it
// (true: it is more than the key had seen)
static bool lp_seen(lp_key_t *k, uint32_t kind, uint32_t v) {
  // (more than the kind's whole range says nothing more, and would take
  // thousands of presses to fade)
  static const uint8_t most[LP_KINDS] = {LP_EV_SPEED_MAX, LP_FIRM_MAX, LP_RT_MAX};
  if (v > most[kind])
    v = most[kind];
  if (v <= k->more.ev[kind] || (k->once & LP_ONCE_LOCKED))
    return false;
  k->more.ev[kind] = (uint8_t)v;
  return true;
}

// One step of a kind, up (stricter, deeper, wider) or down. `rt`: the Rapid
// Trigger distance in use. False at the end of the kind's range.
KP_SMALL static bool lp_move(lp_key_t *k, lp_learned_t *l, uint32_t kind, bool up,
                    uint32_t rt) {
  if (kind == LP_K_SPEED) {
    if (up ? l->speed >= LP_FIRM_ONLY : l->speed <= LP_SPEED_MIN)
      return false;
    l->speed = (uint8_t)(up ? l->speed + 1 : l->speed - 1);
  } else if (kind == LP_K_FIRM) {
    const uint32_t most = lp_firm_most(k);
    if (up && l->firm >= most)
      return false;
    const uint32_t at = lp_firm_at(k, l);
    uint32_t firm = up ? at + LP_FIRM_STEP : lp_firm_down((uint8_t)at, LP_FIRM_MIN);
    if (firm > most)
      firm = most;
    if (firm == l->firm)
      return false;
    l->firm = (uint8_t)firm;
  } else {
    // (wider is lp_bad's own: it knows how far)
    if (up || rt <= LP_RT_MIN || k->more.rt <= LP_RT_LOW)
      return false;
    k->more.rt--;
  }
  return true;
}

// A clean press for a kind: after a run of them the kind goes a step lower,
// unless what the key did that was no press is in the way
KP_SMALL static void lp_good(lp_key_t *k, lp_learned_t *l, uint32_t kind, uint32_t rt) {
  const uint32_t back = lp_back(k, kind);
  // Over where the key starts (misclicks took it there): it comes back a
  // step after LP_QUIET clean presses, as it always did, whatever it has
  // seen and however careful it is under its start. Or one bad minute would
  // keep it slow for good.
  const bool over = kind == LP_K_SPEED  ? l->speed > k->base
                    : kind == LP_K_FIRM ? l->firm >= LP_FIRM_DEFAULT + LP_FIRM_STEP
                                        : false;
  if (k->tick & (over ? LP_QUIET / LP_LOWER_AFTER - 1u : (1u << (2 * back)) - 1u))
    return;
  // The last step lower held for as long as it took to earn: less careful
  // again
  if (k->probe[kind] && !--k->probe[kind] && back)
    lp_back_set(k, kind, back - 1);
  if (k->run[kind] < LP_LOWER_AFTER && ++k->run[kind] < LP_LOWER_AFTER)
    return;
  const uint32_t ev = k->more.ev[kind];
  // (the speed: the limit of the step below stays over the fastest brush)
  const bool free = over || (kind == LP_K_SPEED
                                 ? l->speed > LP_SPEED_MIN &&
                                       lp_ladder_limit[l->speed - 1] > ev
                                 : kind == LP_K_FIRM
                                       ? lp_firm_at(k, l) >= ev + LP_SINK_GAP + LP_FIRM_STEP
                                       : rt > ev + lp_rt_gap(ev));
  if (free && lp_move(k, l, kind, false, rt)) {
    k->run[kind] = 0;
    // (a step back to where it was before is no trial)
    k->probe[kind] = over ? 0 : LP_PROBE;
  }
}

// A misclick of a kind. The kind steps back up at once where it is on trial:
// after a step lower (LP_PROBE), and anywhere under the value the key started
// with. At or over its start one alone can be chance: there it takes a
// second within LP_WINDOW presses. Each step back up makes the kind more
// careful.
KP_SMALL static void lp_bad(lp_key_t *k, lp_learned_t *l, uint32_t kind, uint32_t rt) {
  const uint8_t bit = (uint8_t)(1u << kind);
  const bool again = (k->once & bit) && k->quiet[kind] < LP_WINDOW;
  const bool low = kind == LP_K_SPEED  ? l->speed < k->base
                   : kind == LP_K_FIRM ? lp_firm_at(k, l) < LP_FIRM_DEFAULT
                                       : k->more.rt < 0;
  k->quiet[kind] = 0;
  k->run[kind] = 0;
  if (!again && !low && !k->probe[kind]) {
    k->once |= bit;
    return;
  }
  k->once &= (uint8_t)~bit;
  k->probe[kind] = 0;
  const uint32_t back = lp_back(k, kind);
  if (back < LP_BACK_MAX)
    lp_back_set(k, kind, back + 1);
  const uint32_t ev = k->more.ev[kind];
  if (kind == LP_K_RT) {
    // Wider, in one go past the bounce that let the key go
    int32_t add = (int32_t)ev + LP_RT_GAP - (int32_t)rt;
    if (add < LP_RT_UP)
      add = LP_RT_UP;
    if ((int32_t)rt + add > LP_RT_MAX)
      add = rt < LP_RT_MAX ? LP_RT_MAX - (int32_t)rt : 0;
    k->more.rt = (int8_t)(k->more.rt + add);
    return;
  }
  lp_move(k, l, kind, true, rt);
  if (kind == LP_K_FIRM) {
    // The firm point goes its whole gap past the sink that fired it in one
    // go, up to where it starts (past that: a step at a time)
    uint32_t to = ev + LP_SINK_GAP < LP_FIRM_DEFAULT ? ev + LP_SINK_GAP
                                                     : LP_FIRM_DEFAULT;
    if (to > lp_firm_most(k))
      to = lp_firm_most(k);
    if (l->firm < to)
      l->firm = (uint8_t)to;
  }
}

// What the learning changed: the LP_CHG_* bits, and whether anything kept on
// the keyboard differs
static bool lp_changed(lp_key_t *k, const lp_learned_t *before,
                       const lp_learned_t *l, const lp_more_t *more) {
  k->changed = (uint8_t)(lp_changes(before, l) |
                         (k->more.rt > more->rt   ? LP_CHG_RT_WIDER
                          : k->more.rt < more->rt ? LP_CHG_RT_FINER
                                                  : 0));
  return k->changed != 0 || memcmp(more, &k->more, sizeof(*more)) != 0;
}

// `still`: the stroke ended because the key sat still at `raw`
KP_SMALL static bool lp_stroke_end(lp_key_t *k, lp_learned_t *l, uint8_t rt,
                                   uint8_t raw, bool still) {
  const lp_learned_t before = *l;
  const lp_more_t more = k->more;
  // (once, run, probe, quiet: for a locked profile)
  uint8_t kept[1 + 3 * LP_KINDS];
  _Static_assert(offsetof(lp_key_t, quiet) + LP_KINDS - offsetof(lp_key_t, once) == sizeof(kept),
                 "once, run, probe and quiet lie together");
  memcpy(kept, &k->once, sizeof(kept));
  // A key without early presses: its one point is the firm point
  const bool plain = (k->once & LP_ONCE_PLAIN) != 0;
  const int32_t limit = (int32_t)lp_speed_limit(l) * 16;
  // Its fastest moment, units/ms rounded up
  const uint32_t fastest = ((uint32_t)k->max_speed + 15u) / 16u;
  // A stroke that did not fire but may have been meant: held back, or deeper
  // than any rest movement (the "missed it" key loosens such a key)
  k->near = !k->fired && !still && (k->blocked || k->peak > LP_REST_MAX);
  // Why it ended (the event log reads it): a stroke that never fired is a
  // brush unless a branch below says more
  k->outcome = k->fired ? LP_OUT_CLEAN
               : still  ? LP_OUT_REST
               : k->blocked ? LP_OUT_HELD_BACK
                            : LP_OUT_BRUSH;
  if (!k->fired) {
    if (!still && k->deep_held && !k->blocked && k->max_speed >= limit) {
      k->outcome = LP_OUT_DROPPED;
      // A dropped press: fast, deep enough and held, yet it never fired.
      // LP_MISS_STEPS speed steps looser (a lost input is worse than a
      // misclick), and what spoke for a strict key forgotten
      k->missed = lp_inc16(k->missed);
      lp_forgive(k, plain ? LP_K_FIRM : LP_K_SPEED);
      if (plain) {
        // (no speed to loosen: the point comes up to just over where the
        // press stopped)
        if (l->firm + LP_FIRM_STEP > k->peak)
          l->firm = (uint8_t)(k->peak - LP_FIRM_STEP);
      } else {
        l->speed = (uint8_t)(l->speed > LP_SPEED_MIN + LP_MISS_STEPS
                                 ? l->speed - LP_MISS_STEPS
                                 : LP_SPEED_MIN);
      }
    } else {
      if (still) {
        // Sitting still without firing: a resting finger or drift
        lp_rest_toward(l, raw);
      } else if (k->peak <= LP_REST_MAX && k->max_speed < limit) {
        // Went back up without firing. Small and slow = movement at rest: the
        // top dead zone grows towards it
        lp_rest_toward(l, k->peak);
      }
      // No press, whatever it was: the firm point stays under how deep it
      // went, and the speed limit over how fast it was where a fast press
      // fires (a key held back by a neighbour or a knock was fast because of
      // them)
      if (!k->blocked) {
        lp_seen(k, LP_K_FIRM, k->peak);
        if (!plain && k->peak >= lp_point(l))
          lp_seen(k, LP_K_SPEED, fastest);
      }
    }
  } else {
    k->presses = lp_inc16(k->presses);
    k->tick++;
    for (uint32_t i = 0; i < LP_KINDS; i++)
      if (k->quiet[i] < 255)
        k->quiet[i]++;
    // Shallow: well above how deep this key is usually pressed (a third of
    // it, once that is known), and for a fast press under 0.6 mm, for a slow
    // one barely past the firm point
    const bool usual =
        k->depth_n >= 4 ? (uint32_t)k->peak * 3 * 16 < k->depth_x16 : true;
    const uint32_t firm = lp_firm(l, k, lp_point(l));
    // Only just fast enough to fire: even its fastest moment was under twice
    // the limit. (The speed at the moment it fired is nearly always just
    // over the limit: it fires the moment it gets there.)
    // Twice the limit of the key's start, not of where it is now: as a key
    // tightens, "twice the limit" would grow with it and take more and more
    // real quick taps for misclicks
    const bool marginal =
        k->max_speed < (int32_t)lp_ladder_limit[k->base < LP_SPEED_STEPS ? k->base : LP_SPEED_MAX] * 2 * 16;
    // 4.0: a press that fired at the firm point but was fast at some moment
    // is judged like an early one: with a firm point as low as 0.2 mm a
    // real quick tap often gets there before its speed is confirmed. A slow
    // one is measured from where the firm point starts, not from where it
    // is now: under that, a finger sinking 0.4 mm into the key went as a
    // clean press (and so let the point go lower still).
    const bool quick = k->fired_intent || k->max_speed >= limit;
    const bool shallow =
        usual &&
        (quick ? k->peak < LP_SHALLOW_MAX && marginal
               : k->peak < (firm > LP_FIRM_DEFAULT ? firm : (uint32_t)LP_FIRM_DEFAULT) +
                               LP_FIRM_MARGIN);
    // Held a while: meant, whatever the depth. Not a slow press under where
    // the firm point starts: a finger that rests on the key and sinks stays
    // there just as long, and so far up the two cannot be told apart. (Up to
    // 3.3 the firm point never went under 0.4 mm, where a finger rarely sinks
    // to.)
    const bool held =
        quick ? k->held_us >= LP_HOLD_US
              : k->held_us >= LP_HOLD_FIRM_US && lp_firm_at(k, l) >= LP_FIRM_DEFAULT;
    k->holding = false;
    if (shallow)
      k->outcome = held ? LP_OUT_MEANT : LP_OUT_MISCLICK;
    if (shallow && !held) {
      k->misclicks = lp_inc16(k->misclicks);
      const uint32_t kind = k->fired_intent ? LP_K_SPEED : LP_K_FIRM;
      lp_seen(k, kind, k->fired_intent ? fastest : k->peak);
      lp_bad(k, l, kind, rt);
    } else if (!shallow) {
      // A clean press: learn how deep it usually goes
      if (!k->depth_n)
        k->depth_x16 = (uint16_t)(k->peak * 16);
      else
        k->depth_x16 = (uint16_t)(k->depth_x16 + ((int32_t)k->peak * 16 - k->depth_x16) / 8);
      if (k->depth_n < 255)
        k->depth_n++;
      // (kept on the keyboard once it is known, and again when it has moved
      // LP_DEPTH_BAND: not on every press, which would have every played
      // key written at each save)
      const int32_t depth = k->depth_x16 / 16;
      if (k->depth_n >= 4 && depth &&
          (!k->more.depth || depth > k->more.depth + LP_DEPTH_BAND ||
           depth + LP_DEPTH_BAND < k->more.depth))
        k->more.depth = (uint8_t)depth;
      // Fast or slow, it speaks for both: a clean slow press would have fired
      // sooner with a lower limit, and nothing went wrong at the firm point
      if (!plain)
        lp_good(k, l, LP_K_SPEED, rt);
      lp_good(k, l, LP_K_FIRM, rt);
    }
    // The let-go distance: a stroke that let go and pressed again at once
    // had it too fine
    if (rt) {
      if (k->flutter & LP_FL_SEEN) {
        lp_bad(k, l, LP_K_RT, rt);
      } else {
        lp_good(k, l, LP_K_RT, rt);
      }
    }
    // What the key showed fades: the rest movement is learned again soon if
    // it is still there, the rest lets the key try a step lower later
    if (!(k->tick % LP_DECAY_EVERY) && l->rest)
      l->rest--;
    static const uint16_t fade[LP_KINDS] = {LP_FADE_SPEED, LP_FADE_FIRM,
                                            LP_FADE_RT};
    for (uint32_t i = 0; i < LP_KINDS; i++)
      if (!(k->tick & (fade[i] - 1u)) && k->more.ev[i])
        k->more.ev[i]--;
  }
  k->in_stroke = false;
  if (kept[0] & LP_ONCE_LOCKED) {
    // Locked: the counts went on, what the key learned and what it was on
    // the way to did not (a trial noted here would take a step back after
    // the lock that the key never took)
    *l = before;
    k->more = more;
    memcpy(&k->once, kept, sizeof(kept));
    k->changed = 0;
    return false;
  }
  return lp_changed(k, &before, l, &more);
}

KP_SMALL bool lp_mark_misclick(lp_key_t *k, lp_learned_t *l) {
  const lp_learned_t before = *l;
  const lp_more_t more = k->more;
  lp_clamp(l);
  k->misclicks = lp_inc16(k->misclicks);
  // As a misclick after a step lower: one step stricter now, and more
  // careful
  const uint32_t kind = k->once & LP_ONCE_PLAIN ? LP_K_FIRM : LP_K_SPEED;
  k->probe[kind] = 1;
  lp_bad(k, l, kind, 0);
  return memcmp(&before, l, sizeof(before)) != 0 ||
         memcmp(&more, &k->more, sizeof(more)) != 0;
}

KP_SMALL bool lp_mark_missed(lp_key_t *k, lp_learned_t *l) {
  const lp_learned_t before = *l;
  const lp_more_t more = k->more;
  lp_clamp(l);
  // As a dropped press: what spoke for a strict key is forgotten
  k->missed = lp_inc16(k->missed);
  const bool plain = (k->once & LP_ONCE_PLAIN) != 0;
  lp_forgive(k, plain ? LP_K_FIRM : LP_K_SPEED);
  k->near = false;
  if (!plain && l->speed > LP_SPEED_MIN)
    l->speed--;
  else
    l->firm = lp_firm_down((uint8_t)lp_firm_at(k, l), LP_FIRM_MIN);
  return memcmp(&before, l, sizeof(before)) != 0 ||
         memcmp(&more, &k->more, sizeof(more)) != 0;
}

// One scan of a key that learns, whatever decides its presses
typedef struct {
  uint8_t raw;      // travel before dead zones
  uint8_t rt;       // the let-go distance in use (0: nothing learned about it)
  bool pressed;
  bool by_intent;   // the press came early, by its speed
  bool held_back;   // a guard kept an early press from firing
  bool repress;     // the press came after a lift, without a fresh stroke
  int32_t speed;    // downward, x16
  uint32_t down_us; // when it was last pressed
} lp_in_t;

static bool lp_scan(lp_key_t *k, lp_learned_t *l, const lp_in_t *st,
                    uint32_t now_us) {
  const uint8_t raw = st->raw, rt = st->rt;
  // Values saved by older firmware come into the current bounds (and are
  // saved again)
  bool changed = lp_clamp(l);
  const uint32_t gate = (uint32_t)l->rest + 2;
  const bool rising = st->pressed && !k->was_pressed;
  const bool falling = !st->pressed && k->was_pressed;
  k->was_pressed = st->pressed;
  if (!k->in_stroke) {
    if (raw < gate && !rising)
      return changed;
    k->in_stroke = true;
    k->fired = k->fired_intent = false;
    k->peak = raw;
    k->max_speed = 0;
    k->held_us = 0;
    k->holding = false;
    k->still_ref = raw;
    k->still_us = now_us;
    k->deep = k->deep_held = k->blocked = false;
    k->flutter = 0;
    k->start_us = now_us;
    k->outcome = LP_OUT_NONE;
  }
  if (raw > k->peak)
    k->peak = raw;
  k->blocked |= st->held_back;
  if (raw < LP_MISS_DEPTH) {
    k->deep = false;
  } else if (!k->deep) {
    k->deep = true;
    k->deep_us = now_us;
  } else if (now_us - k->deep_us >= LP_MISS_HOLD_US) {
    k->deep_held = true;
  }
  if (st->speed > k->max_speed)
    k->max_speed = (int16_t)(st->speed < INT16_MAX ? st->speed : INT16_MAX);
  if (rising) {
    if (!k->fired) {
      // Only the first press of a stroke is judged (Rapid Trigger re-presses
      // after a lift are deliberate)
      k->fired = true;
      k->fired_intent = st->by_intent;
      k->fire_us = now_us;
      k->fire_raw = raw;
      k->holding = true;
    } else {
      // ... unless it comes this soon after the let-go: no finger does that,
      // the let-go was the finger's bounce (and `pend` how far it went).
      // A bounce is small: after a rise of more than LP_RT_MAX the press is
      // one more press, however soon (the widest let-go distance would have
      // let go too: nothing for the learner to mend)
      const uint32_t rise = k->ext > raw ? (uint32_t)k->ext - raw : 0;
      if (rise > LP_RT_MAX || k->pend > LP_RT_MAX) {
        k->flutter |= LP_FL_FAR;
      } else {
        k->flutter &= (uint8_t)~LP_FL_FAR;
        if (now_us - k->letgo_us < LP_FLUTTER_US) {
          k->flutter |= LP_FL_SEEN;
          changed |= lp_seen(k, LP_K_RT, k->pend);
        }
      }
    }
    k->ext = raw;
    k->pend = 0;
    k->flutter &= (uint8_t)~LP_FL_SLOW;
  } else if (st->pressed) {
    // How far the pressed key rises and comes back in its first moments
    // (later the hold guard keeps it down): the finger's bounce, which
    // Rapid Trigger must stay over. A bounce is small and quick: a rise of
    // more than LP_RT_MAX, or one that takes longer than LP_FLUTTER_US to
    // come back, is the finger's own doing (a lift that did not let go, a
    // key eased up and pressed down again) and says nothing about it. (Those
    // walked the distance up, a step for every such lift, and took thousands
    // of presses to fade.)
    const uint8_t ms = (uint8_t)(now_us >> 10);
    if (raw + 1u >= k->ext) {
      if (k->pend && k->pend <= LP_RT_MAX && !(k->flutter & LP_FL_SLOW))
        changed |= lp_seen(k, LP_K_RT, k->pend);
      k->pend = 0;
      k->flutter &= (uint8_t)~LP_FL_SLOW;
      if (raw > k->ext)
        k->ext = raw;
    } else if (!k->pend) {
      if (now_us - st->down_us < SOUL_HOLD_US) {
        k->rise_ms = ms;
        k->pend = (uint8_t)(k->ext - raw);
      }
    } else {
      if ((uint8_t)(ms - k->rise_ms) > LP_FLUTTER_US / 1000u)
        k->flutter |= LP_FL_SLOW;
      if (k->ext - raw > k->pend)
        k->pend = (uint8_t)(k->ext - raw);
    }
  } else if (k->fired) {
    // Let go: how far it rises, in case it comes straight back
    if (falling) {
      k->letgo_us = now_us;
      k->pend = 0;
      // A press after a lift that is over this soon was the same bounce
      if (st->repress && !(k->flutter & LP_FL_FAR) &&
          now_us - st->down_us < LP_FLUTTER_US)
        k->flutter |= LP_FL_SEEN;
    }
    if (k->ext > raw && k->ext - raw > k->pend &&
        now_us - k->letgo_us < LP_FLUTTER_US)
      k->pend = (uint8_t)(k->ext - raw);
  }
  if (k->holding && (falling || raw + LP_STILL_BAND < k->fire_raw)) {
    // How long it stayed down at least as deep as where it fired (a slow
    // sink that turns straight back is not a hold, a held key is)
    k->holding = false;
    k->held_us = now_us - k->fire_us;
  }
  if (raw < gate && !st->pressed)
    return lp_stroke_end(k, l, rt, raw, false) || changed;
  // A stroke that is not pressed and has not moved for a while is the key
  // at rest (a finger resting on it, or drift): it ends there
  if (st->pressed || raw > k->still_ref + LP_STILL_BAND ||
      raw + LP_STILL_BAND < k->still_ref) {
    k->still_ref = raw;
    k->still_us = now_us;
  } else if (now_us - k->still_us >= LP_STILL_US) {
    return lp_stroke_end(k, l, rt, raw, true) || changed;
  }
  return changed;
}

bool lp_feed(lp_key_t *k, lp_learned_t *l, uint8_t raw, uint8_t rt,
             const intent_state_t *st, uint32_t now_us) {
  const lp_in_t in = {raw,           rt,          st->pressed,    st->by_intent,
                      st->held_back, st->repress, st->speed.last, st->down_us};
  k->once &= (uint8_t)~LP_ONCE_PLAIN;
  k->cap = 0;
  return lp_scan(k, l, &in, now_us);
}

bool lp_feed_plain(lp_key_t *k, lp_learned_t *l, uint8_t raw, uint8_t own,
                   uint8_t rt, bool pressed, int32_t speed, uint32_t held_us,
                   uint32_t now_us) {
  const uint32_t down_us = now_us - held_us;
  const lp_in_t in = {raw, rt, pressed, false, false,
                      // (pressed again later than the stroke's first press)
                      k->fired && (int32_t)(down_us - k->fire_us) > 1000,
                      speed, down_us};
  k->once |= LP_ONCE_PLAIN;
  // (never deeper than the point its owner set, and the next step lower
  // starts there: lp_firm_most, lp_firm_at)
  k->cap = own;
  return lp_scan(k, l, &in, now_us);
}

//--------------------------------------------------------------------+
// 2.25: actuation and Rapid Trigger from the keyboard alone
//--------------------------------------------------------------------+

static uint8_t ob_shift(uint8_t v, int32_t d, uint8_t lo, uint8_t hi) {
  const int32_t n = (int32_t)v + d;
  if (d > 0 && n > hi)
    return v > hi ? v : hi;
  if (d < 0 && n < lo)
    return v < lo ? v : lo;
  return (uint8_t)n;
}

KP_SMALL bool ob_move(uint8_t *point, uint8_t *rt_down, uint8_t *rt_up, int32_t ap,
             int32_t rt) {
  const uint8_t p = *point, d = *rt_down, u = *rt_up;
  *point = ob_shift(p, ap, OB_AP_MIN, OB_AP_MAX);
  if (d) {
    *rt_down = ob_shift(d, rt, OB_RT_MIN, OB_RT_MAX);
    if (u)
      *rt_up = ob_shift(u, rt, OB_RT_MIN, OB_RT_MAX);
  }
  return *point != p || *rt_down != d || *rt_up != u;
}

int8_t ob_add(int8_t steps, int32_t d) {
  return (int8_t)CLAMP((int32_t)steps + d, -OB_STEPS_MAX, OB_STEPS_MAX);
}

uint8_t ob_readout(uint8_t units, uint32_t um) {
  const uint32_t v =
      ((uint32_t)units * SOUL_TRAVEL_UM + 255 * um / 2) / (255 * um);
  return (uint8_t)(v > 99 ? 99 : v);
}
