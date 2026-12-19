/*
 * Soul overlay for Sonix SN34F280 keyboards (stock AULA firmware kept).
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 *
 * What this is
 * ------------
 * A small piece of code that is added to the keyboard maker's OWN firmware
 * image, in empty flash ("code cave"), and called once per pass of the stock
 * main loop. The stock firmware keeps doing everything it did: Hall-effect
 * scan, calibration, actuation, Rapid Trigger, its own SOCD / DKS / Mod-tap,
 * USB, 2.4 GHz, lighting, and the in-place Sonix update channel (interface 3)
 * that is the way back to stock. This code only ADDS two Soul features:
 *
 *  - Quick Stop (Soul fw/src/soul.c soul_qstop_task): when one key of a pair
 *    (A/D, W/S) that was held at least 80 ms is let go and the other key of
 *    the pair is not down, the other key's keycode is tapped for qstop_ms
 *    (counter-strafe). Ends early when the let-go key comes back down. A
 *    tapped key you are now holding yourself stays down.
 *  - Multi-tap (Soul soul_multi_task): one press of a key sends it `count`
 *    times, `gap_ms` apart; it ends as the key really is.
 *
 * Plus a safety switch: hold the "bypass" key (Esc by default) while plugging
 * in and for 2 s after: the overlay does nothing until the next plug-in.
 *
 * Where the addresses come from
 * -----------------------------
 * Every stock address below is for ONE image: AULA MINI 60 HE PRO firmware
 * v1.53, SHA-256 5180465c...96d4, and comes from the public reverse
 * engineering in cvanelteren/OpenAula (GPL-3.0): docs/QMK_SHIM.md,
 * docs/HE_ALGORITHM.md, tools/patches/layer_overlay/layer_overlay.c. The
 * primitives used here are the ones OpenAula's own overlay used on a real
 * board (Space Cadet and a nav layer, flashed and confirmed 2026-06-20):
 *   - ms counter          u32 @ 0x20000480
 *   - held-key bitmap     16 bytes @ 0x20003512, bit = electrical key index
 *                         (set by the stock scanner for keys on their default
 *                         keycode, "type 0")
 *   - synthetic key event keycode @ 0x20000080, down flag @ 0x20000084, then
 *                         call the stock event builder at 0x11CEC (Thumb)
 *   - free RAM above the initial stack pointer 0x20007570 (0x20007580+)
 * This file is clean code written for Soul; the emit_key() critical section
 * follows OpenAula's layer_overlay.c (GPL-3.0), credited there.
 *
 * Nothing here writes flash, the USB stack, option bytes or settings.
 */
#include <stdint.h>

/* ---- stock firmware addresses ---------------------------------------------
 * One set per stock image ("recipe" in tools/sonix_overlay.py), passed in as
 * -D flags by the builder. The defaults are MINI 60 HE PRO v1.53. Other
 * recipes (e.g. MINI 60 HE MAX v1.52) give their own values; how each was
 * found is written next to the recipe. */
#ifndef SX_TIMER_ADDR
#define SX_TIMER_ADDR 0x20000480u
#endif
#ifndef SX_HELD_ADDR
#define SX_HELD_ADDR 0x20003512u
#endif
#ifndef SX_EVKEY_ADDR
#define SX_EVKEY_ADDR 0x20000080u
#endif
#ifndef SX_EVDOWN_ADDR
#define SX_EVDOWN_ADDR 0x20000084u
#endif
#ifndef SX_EMIT_ADDR
#define SX_EMIT_ADDR 0x00011CECu
#endif
#ifndef SX_STATE_ADDR
#define SX_STATE_ADDR 0x20007580u
#endif
#define TIMER_MS    (*(volatile uint32_t *)SX_TIMER_ADDR)
#define HELD_BITMAP ((volatile uint8_t *)SX_HELD_ADDR)
#define HELD_BYTES  16u
#define EVENT_KEY   (*(volatile uint8_t *)SX_EVKEY_ADDR)
#define EVENT_DOWN  (*(volatile uint8_t *)SX_EVDOWN_ADDR)
#define EMIT_EVENT  ((void (*)(void))(SX_EMIT_ADDR | 1u))
#define NUM_IDX     128u

/* ---- settings block, filled in by tools/sonix_overlay.py / app/sonix.mjs -- */
#define SX_CFG_MAGIC 0x564F5853u /* "SXOV" */
#define SX_NUM_PAIRS 4u
#define SX_NUM_MULTI 4u
#define SX_FLAG_QSTOP  0x01u
#define SX_FLAG_MULTI  0x02u
#define SX_FLAG_BYPASS 0x04u
#define SX_NONE 0xFFu

typedef struct __attribute__((packed)) {
  uint8_t idx[2]; /* electrical key index, 0xFF = unused */
  uint8_t kc[2];  /* HID keycode each key sends by default */
} sx_pair_t;

typedef struct __attribute__((packed)) {
  uint8_t idx;    /* 0xFF = unused */
  uint8_t kc;
  uint8_t count;  /* 2..8 */
  uint8_t gap_ms; /* 5..50 */
} sx_multi_t;

typedef struct __attribute__((packed)) {
  uint32_t magic;
  uint8_t version;
  uint8_t flags;
  uint8_t qstop_ms;   /* 1..150 */
  uint8_t bypass_idx; /* electrical index of the bypass key, 0xFF = none */
  sx_pair_t pairs[SX_NUM_PAIRS];
  sx_multi_t multi[SX_NUM_MULTI];
  uint8_t reserved[24];
} sx_cfg_t;

_Static_assert(sizeof(sx_cfg_t) == 64, "settings block is 64 bytes");

/* Defaults: everything off (the builder turns on what the user picked). The
 * block is `volatile` so the compiler reads it from flash at run time and
 * the builder can change the bytes after linking. */
__attribute__((section(".soulcfg"), used))
const volatile sx_cfg_t sx_cfg = {
  .magic = SX_CFG_MAGIC, .version = 1, .flags = 0, .qstop_ms = 40,
  .bypass_idx = SX_NONE,
  .pairs = {{{SX_NONE, SX_NONE}, {0, 0}}, {{SX_NONE, SX_NONE}, {0, 0}},
            {{SX_NONE, SX_NONE}, {0, 0}}, {{SX_NONE, SX_NONE}, {0, 0}}},
  .multi = {{SX_NONE, 0, 0, 0}, {SX_NONE, 0, 0, 0},
            {SX_NONE, 0, 0, 0}, {SX_NONE, 0, 0, 0}},
};

/* ---- our RAM (above the stock stack top, as OpenAula's overlay) ------------ */
#define SX_STATE_MAGIC 0x31585353u /* "SSX1" */
#define QSTOP_HELD_MS 80u
#define QSTOP_MAX_MS 150u
#define BYPASS_WINDOW_MS 2000u

typedef struct {
  uint8_t on;
  uint8_t keycode;
  uint8_t tapped;   /* index of the key whose keycode is tapped */
  uint8_t released; /* index of the key that was let go */
  uint32_t until_ms;
  uint8_t down[2];
  uint8_t pad[2];
  uint32_t since[2];
} sx_qs_t;

typedef struct {
  uint8_t on;
  uint8_t down; /* what we send now */
  uint8_t left; /* changes still to send */
  uint8_t was;  /* key held last tick */
  uint32_t next_ms;
} sx_mt_t;

typedef struct {
  uint32_t magic;
  uint32_t last_ms;
  uint32_t boot_ms;
  uint8_t bypass;
  uint8_t pad[3];
  sx_qs_t qs[SX_NUM_PAIRS];
  sx_mt_t mt[SX_NUM_MULTI];
  uint32_t emitted; /* count of synthetic events, for debugging */
} sx_state_t;

_Static_assert(sizeof(sx_state_t) <= 0x200, "state fits SX_STATE_ADDR..+0x200");
#define S ((volatile sx_state_t *)SX_STATE_ADDR)

static int held(uint8_t idx) {
  if (idx >= NUM_IDX)
    return 0;
  return (HELD_BITMAP[idx >> 3] >> (idx & 7u)) & 1u;
}

/* One synthetic key event through the stock report builder. The two staging
 * bytes and the call are kept atomic against the scan interrupt. */
static void emit_key(uint8_t keycode, int down) {
  uint32_t primask;
  __asm volatile("mrs %0, primask\n cpsid i" : "=r"(primask)::"memory");
  EVENT_KEY = keycode;
  EVENT_DOWN = down ? 1u : 0u;
  EMIT_EVENT();
  __asm volatile("msr primask, %0" ::"r"(primask) : "memory");
  S->emitted++;
}

static int pair_used(const volatile sx_pair_t *p) {
  return p->idx[0] < NUM_IDX && p->idx[1] < NUM_IDX && p->idx[0] != p->idx[1] &&
         p->kc[0] >= 0x04 && p->kc[0] <= 0xE7 && p->kc[1] >= 0x04 && p->kc[1] <= 0xE7;
}

static int multi_used(const volatile sx_multi_t *m) {
  return m->idx < NUM_IDX && m->kc >= 0x04 && m->kc <= 0xE7 && m->count >= 2 &&
         m->count <= 8;
}

/* End a Quick Stop tap; the keycode stays if that key is really held now. */
static void qstop_end(volatile sx_qs_t *q) {
  if (q->on) {
    if (!held(q->tapped))
      emit_key(q->keycode, 0);
    q->on = 0;
  }
}

/* End a Multi-tap, leaving the keycode as the key really is. */
static void multi_end(volatile sx_mt_t *t, const volatile sx_multi_t *m) {
  if (!t->on)
    return;
  if (held(m->idx)) {
    if (!t->down)
      emit_key(m->kc, 1);
  } else if (t->down) {
    emit_key(m->kc, 0);
  }
  t->on = 0;
}

static void state_reset(uint32_t now) {
  volatile sx_state_t *s = S;
  for (uint32_t p = 0; p < SX_NUM_PAIRS; p++) {
    s->qs[p].on = 0;
    s->qs[p].down[0] = s->qs[p].down[1] = 0;
  }
  for (uint32_t i = 0; i < SX_NUM_MULTI; i++) {
    s->mt[i].on = 0;
    s->mt[i].was = 1; /* a key held now needs a new press to start one */
  }
  s->boot_ms = now;
  s->bypass = 0;
  s->emitted = 0;
  s->last_ms = now;
  s->magic = SX_STATE_MAGIC;
}

static void qstop_task(uint32_t now) {
  const uint32_t on = sx_cfg.flags & SX_FLAG_QSTOP;
  uint32_t ms = sx_cfg.qstop_ms;
  if (!ms || ms > QSTOP_MAX_MS)
    ms = 40;
  for (uint32_t p = 0; p < SX_NUM_PAIRS; p++) {
    volatile sx_qs_t *q = &S->qs[p];
    const volatile sx_pair_t *pr = &sx_cfg.pairs[p];
    if (q->on && ((int32_t)(now - q->until_ms) >= 0 || held(q->released)))
      qstop_end(q);
    if (!pair_used(pr)) {
      q->down[0] = q->down[1] = 0;
      continue;
    }
    uint8_t down[2];
    for (uint32_t i = 0; i < 2; i++) {
      down[i] = (uint8_t)held(pr->idx[i]);
      if (down[i] && !q->down[i])
        q->since[i] = now;
    }
    for (uint32_t i = 0; i < 2; i++) {
      const uint32_t o = 1 - i;
      if (on && !q->on && q->down[i] && !down[i] && !down[o] &&
          now - q->since[i] >= QSTOP_HELD_MS) {
        emit_key(pr->kc[o], 1);
        q->on = 1;
        q->keycode = pr->kc[o];
        q->tapped = pr->idx[o];
        q->released = pr->idx[i];
        q->until_ms = now + ms;
      }
    }
    q->down[0] = down[0];
    q->down[1] = down[1];
  }
}

static void multi_task(uint32_t now) {
  const uint32_t on = sx_cfg.flags & SX_FLAG_MULTI;
  for (uint32_t i = 0; i < SX_NUM_MULTI; i++) {
    volatile sx_mt_t *t = &S->mt[i];
    const volatile sx_multi_t *m = &sx_cfg.multi[i];
    const int used = on && multi_used(m);
    const int pressed = used && held(m->idx);
    if (t->on && (int32_t)(now - t->next_ms) >= 0) {
      if (t->left) {
        t->down = !t->down;
        emit_key(m->kc, t->down);
        t->left--;
        uint32_t gap = m->gap_ms;
        gap = gap < 5 ? 5 : gap > 50 ? 50 : gap;
        t->next_ms = now + gap;
      } else {
        multi_end(t, m);
      }
    }
    if (pressed && !t->was && !t->on) {
      uint32_t gap = m->gap_ms;
      gap = gap < 5 ? 5 : gap > 50 ? 50 : gap;
      t->on = 1;
      t->down = 1; /* the key's own press, sent by the stock firmware */
      t->left = (uint8_t)((m->count - 1u) * 2u);
      t->next_ms = now + gap;
    }
    t->was = (uint8_t)pressed;
  }
}

/* Called from the hook once per pass of the stock main loop, before the
 * stock call it replaced. */
void sx_tick_c(void) {
  const uint32_t now = TIMER_MS;
  volatile sx_state_t *s = S;
  if (sx_cfg.magic != SX_CFG_MAGIC || sx_cfg.version != 1)
    return;
  if (s->magic != SX_STATE_MAGIC || now < s->last_ms) {
    /* First pass after power-up, a restart or the timer wrapping: let go of
     * anything we were sending (harmless after a restart), start over. */
    if (s->magic == SX_STATE_MAGIC) {
      for (uint32_t p = 0; p < SX_NUM_PAIRS; p++)
        if (s->qs[p].on)
          emit_key(s->qs[p].keycode, 0);
      for (uint32_t i = 0; i < SX_NUM_MULTI; i++)
        if (s->mt[i].on && s->mt[i].down)
          emit_key(sx_cfg.multi[i].kc, 0);
    }
    state_reset(now);
  }
  s->last_ms = now;
  if (s->bypass)
    return;
  if ((sx_cfg.flags & SX_FLAG_BYPASS) && now - s->boot_ms < BYPASS_WINDOW_MS &&
      held(sx_cfg.bypass_idx)) {
    /* Safety switch: stop everything we started and stay out of the way
     * until the next plug-in. */
    for (uint32_t p = 0; p < SX_NUM_PAIRS; p++)
      qstop_end(&s->qs[p]);
    for (uint32_t i = 0; i < SX_NUM_MULTI; i++)
      multi_end(&s->mt[i], &sx_cfg.multi[i]);
    s->bypass = 1;
    return;
  }
  qstop_task(now);
  multi_task(now);
}
