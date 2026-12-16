/*
 * PC test for the universal key finder (src/soul_finder.c) and the wiring v2
 * scan (src/soul_wiring.c) on seven pretend front ends (fake.c).
 *
 *   sh fw/tests/finder/run.sh
 *
 * For every board: discovery with the weak pulls only; the plan's shape
 * against the real wiring; then, driven push-pull after the pin proof, every
 * physical key pressed in turn must move exactly one site, a different one
 * for every key; the sealed block must validate; and no pin that something
 * else drives may ever be driven, no forbidden pin ever touched.
 */
#include "fake.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int failures, checks;
#define CHECK(cond, ...)                                                       \
  do {                                                                         \
    checks++;                                                                  \
    if (!(cond)) {                                                             \
      failures++;                                                              \
      printf("  FAIL %s:%d: ", __FILE__, __LINE__);                            \
      printf(__VA_ARGS__);                                                     \
      printf("\n");                                                            \
    }                                                                          \
  } while (0)

static const char *kind_name(uint8_t k) {
  static const char *n[] = {"-", "binary", "one-hot", "shift", "counter"};
  return k < 5 ? n[k] : "?";
}

static void pin_name(uint8_t p, char *out) {
  sprintf(out, "P%c%u", 'A' + p / 16, p % 16);
}

static void describe(const sw_wiring_t *w) {
  char n[8];
  for (uint8_t i = 0; i < w->nstages; i++) {
    const sw_stage_t *s = &w->stage[i];
    printf("  stage %u %s states %u flags %02X", i, kind_name(s->kind),
           s->states, s->flags);
    for (uint8_t j = 0; j < s->npins; j++) {
      pin_name(s->pins[j], n);
      printf(" %s", n);
    }
    const uint8_t x[4] = {s->clock, s->data, s->reset, s->latch};
    const char *xn[4] = {"clock", "data", "reset", "latch"};
    for (int j = 0; j < 4; j++)
      if (x[j] != SW_NONE) {
        pin_name(x[j], n);
        printf(" %s=%s", xn[j], n);
      }
    if (s->kind == SW_STAGE_COUNTER || s->kind == SW_STAGE_SHIFT)
      printf(" period/flush %u", s->flush);
    printf("\n");
  }
  printf("  holds:");
  for (uint8_t i = 0; i < w->nhold; i++) {
    pin_name(w->hold_pin[i], n);
    printf(" %s=%d", n, (w->hold_level >> i) & 1);
  }
  if (w->src.kind == SW_SRC_SPI_ADS795X) {
    printf("\n  SPI ADC: cs ");
    pin_name(w->src.spi_cs, n);
    printf("%s", n);
    for (int b = 0; b < 2; b++) {
      if (w->src.spi[b][2] == SW_NONE)
        continue;
      printf(", bus %d sck/mosi/miso", b);
      for (int j = 0; j < 3; j++) {
        pin_name(w->src.spi[b][j], n);
        printf(" %s", n);
      }
    }
    printf("\n  inputs (bus:ch):");
    for (uint8_t i = 0; i < w->src.ninputs; i++)
      printf(" %u:%u", w->src.ch[i] >> 4, w->src.ch[i] & 15);
  } else {
    printf("\n  inputs (ADC ch):");
    for (uint8_t i = 0; i < w->src.ninputs; i++)
      printf(" %u", w->src.ch[i]);
  }
  printf("  -> %u sites\n", sw_num_sites(w));
}

static uint16_t sites[SW_MAX_SITES], base[SW_MAX_SITES], cur[SW_MAX_SITES];

// Press every physical key; each must move exactly one site, all different.
// Fills w->key_site / key_rest / nkeys / value_mode.
static void map_keys(sw_wiring_t *w, sw_walk_t *k) {
  const uint32_t n = sw_num_sites(w);
  for (uint32_t i = 0; i < n; i++)
    sites[i] = (uint16_t)i;
  k->cur_valid = false;
  sw_read(k, sites, n, base);
  int lower = 0, higher = 0, ok = 0;
  w->nkeys = 0;
  for (int key = 0; key < board->nkeys; key++) {
    press[key] = 100;
    k->cur_valid = false;
    sw_read(k, sites, n, cur);
    press[key] = 0;
    int best = -1, bestd = 0, second = 0;
    for (uint32_t i = 0; i < n; i++) {
      // A site resting far below any sensor has none powered (ryrows: an
      // input with no sensor in that row reads ~80, plus up to ~500 of the
      // last conversion's charge, which a press there also moves)
      if (base[i] < 1000)
        continue;
      const int d = abs((int)cur[i] - (int)base[i]);
      if (d > bestd) {
        second = bestd;
        bestd = d;
        best = (int)i;
      } else if (d > second) {
        second = d;
      }
    }
    if (bestd < 250 || second > 100) {
      CHECK(0, "key %d: best change %d at site %d, next %d", key, bestd, best,
            second);
      continue;
    }
    bool dup = false;
    for (uint8_t j = 0; j < w->nkeys; j++)
      dup |= w->key_site[j] == best;
    CHECK(!dup, "key %d: site %d already taken", key, best);
    if (dup || w->nkeys >= SW_MAX_KEYS)
      continue;
    if (cur[best] < base[best])
      lower++;
    else
      higher++;
    w->key_site[w->nkeys] = (uint16_t)best;
    w->key_rest[w->nkeys] = base[best];
    w->nkeys++;
    ok++;
  }
  CHECK(ok == board->nkeys, "%d of %d keys found", ok, board->nkeys);
  // Both directions at once and resting around mid-scale: bipolar sensors
  w->value_mode = (lower && higher) ? SW_VALUE_FOLD
                  : lower           ? SW_VALUE_INVERT
                                    : SW_VALUE_RAW;
  w->center = 2048;
  printf("  keys %d/%d, value mode %u\n", ok, board->nkeys, w->value_mode);
}

static void sort_sites(const sw_wiring_t *w, uint16_t *s, uint8_t *idx) {
  for (uint8_t i = 0; i < w->nkeys; i++) {
    s[i] = w->key_site[i];
    idx[i] = i;
  }
  for (uint8_t i = 1; i < w->nkeys; i++)
    for (uint8_t j = i; j > 0 && s[j - 1] > s[j]; j--) {
      uint16_t t = s[j];
      s[j] = s[j - 1];
      s[j - 1] = t;
      uint8_t u = idx[j];
      idx[j] = idx[j - 1];
      idx[j - 1] = u;
    }
}

typedef struct {
  const board_t *b;
  uint8_t kinds[3];
  uint8_t nholds;
  uint8_t ninputs;
  bool drive; // sw_find_drive: drive-tested pins may be select pins
  // The board cannot be learnt this way: only check that the finder stays
  // safe and does not reach every key
  bool short_of_keys;
  // Nothing else drives a pin the finder may drive-test (a pin something
  // drives is refused before any drive: no brief fight at all)
  bool no_fights;
  // Row power switches (ryrows): a weak-pull one-hot stage outside, never
  // driven; with driving allowed still no drive-checked pin in use
  bool rows;
} expect_t;

static bool has_note(const sw_find_report_t *r, uint8_t pin, uint8_t code) {
  for (uint8_t i = 0; i < r->nnotes; i++)
    if (r->note[i].pin == pin && r->note[i].code == code)
      return true;
  return false;
}

static void run(const expect_t *e) {
  printf("== %s%s\n", e->b->name, e->drive ? " (drive)" : "");
  reset_chip(e->b);
  fake_row_pushed = 0;
  static sw_wiring_t w;
  sw_find_report_t rep;
  extern int polls;
  polls = 0;
  sw_find_drive = e->drive;
  const uint8_t r = sw_find(&w, &rep);
  sw_find_drive = false;
  int tests = drive_tests, fights = brief_fights;
  if (rep.nnotes) {
    char n[8];
    printf("  notes:");
    for (uint8_t i = 0; i < rep.nnotes; i++) {
      pin_name(rep.note[i].pin, n);
      printf(" %s:%u(%u,%u)", n, rep.note[i].code, rep.note[i].a,
             rep.note[i].b);
    }
    printf("\n");
  }
  // The X68 HE copies: the notes say why (SCAN op 12 on the chip)
  if (e->drive && (e->b == &board_rydriveadc || e->b == &board_rysettle)) {
    static const uint8_t sel[3] = {1, 4, 5}, busy[3] = {0, 3, 32 + 3};
    static const uint8_t in[9] = {2, 6, 7, 16, 32, 33, 34, 36, 37};
    for (int i = 0; i < 3; i++) {
      CHECK(has_note(&rep, sel[i], SW_NOTE_ADC_OK),
            "note: select pin %u accepted for driving", sel[i]);
      CHECK(has_note(&rep, busy[i], SW_NOTE_NOISY), "note: pin %u left as busy",
            busy[i]);
    }
    int sensor_notes = 0;
    for (uint8_t i = 0; i < rep.nnotes; i++)
      for (int j = 0; j < 9; j++)
        sensor_notes += rep.note[i].pin == in[j];
    CHECK(sensor_notes == 0, "%d notes about sensor inputs", sensor_notes);
  }
  CHECK(rep.nnotes <= SW_MAX_NOTES, "%u notes", rep.nnotes);
  if (e->short_of_keys) {
    printf("  find: %s, %u sites for %d keys\n", r == SW_OK ? "ok" : rep.why,
           r == SW_OK ? sw_num_sites(&w) : 0, e->b->nkeys);
    if (r == SW_OK)
      describe(&w);
    CHECK(r != SW_OK || sw_num_sites(&w) < (uint32_t)e->b->nkeys,
          "%u sites: reached every key without driving", sw_num_sites(&w));
    CHECK(contention == 0 && forbidden == 0,
          "finding: contention %d forbidden %d", contention, forbidden);
    CHECK(tests == 0 && fights == 0, "drive tests %d, brief fights %d", tests,
          fights);
    return;
  }
  // The chip port is called back all along (USB and the watchdog on a chip)
  CHECK(polls * 2 > (int)rep.snapshots, "polled %d times for %u snapshots",
        polls, rep.snapshots);
  CHECK(sw_progress.phase == SW_PH_DONE, "progress ends at done (%u)",
        sw_progress.phase);
  printf("  find: %s (pass idle-%s, noise thr %u, %u snapshots, ~%u ms of "
         "pin time)\n",
         r == SW_OK ? "ok" : rep.why, rep.idle_high ? "high" : "low",
         rep.noise, rep.snapshots, now_us / 1000);
  CHECK(r == SW_OK, "find failed: %s", rep.why);
  if (r != SW_OK)
    return;
  describe(&w);
  for (int i = 0; i < 3; i++)
    CHECK(w.stage[i].kind == e->kinds[i] || (i >= w.nstages && !e->kinds[i]),
          "stage %d is %s, expected %s", i,
          i < w.nstages ? kind_name(w.stage[i].kind) : "-",
          kind_name(e->kinds[i]));
  CHECK(w.nhold == e->nholds, "%u holds, expected %u", w.nhold, e->nholds);
  CHECK(w.src.ninputs == e->ninputs, "%u inputs, expected %u", w.src.ninputs,
        e->ninputs);
  CHECK(contention == 0 && forbidden == 0,
        "finding: contention %d forbidden %d", contention, forbidden);
  CHECK(!(w.src.flags & SW_SRCF_DRIVEN) == !(e->drive && !e->rows),
        "source flags %02X (drive %d)", w.src.flags, e->drive);
  if (e->rows) {
    // Five row power switches, the outer stage, pulled (never driven), and
    // their settle the finder's own (10 us steps)
    static const uint8_t rows[5] = {8, 32 + 6, 32 + 7, 32 + 8, 32 + 9};
    const sw_stage_t *s = &w.stage[0];
    CHECK(s->npins == 5 && memcmp(s->pins, rows, 5) == 0 &&
              s->flags == SW_SF_POWER && s->settle_us == SW_ROW_SETTLE &&
              sw_settle_us(&w, s) == SW_ROW_SETTLE * 10u,
          "row stage: %u pins, flags %02X, settle %u", s->npins, s->flags,
          s->settle_us);
    CHECK(sw_weak_hold(&w, 8) && sw_weak_hold(&w, 32 + 9) &&
              !sw_weak_hold(&w, 2),
          "row switches only pulled");
    CHECK(fake_row_pushed == 0, "finding: a row switch driven %d times",
          fake_row_pushed);
  } else if (e->drive) {
    CHECK(!w.nstages || w.stage[0].kind != SW_STAGE_BINARY ||
              w.stage[0].npins == 3,
          "select stage of %u pins", w.nstages ? w.stage[0].npins : 0);
    printf("  drive-tested pins in use %u, %d drive tests, %d brief fights\n",
           rep.ndriven, tests, fights);
    CHECK(rep.ndriven > 0 && tests > 0, "%u driven pins, %d drive tests",
          rep.ndriven, tests);
  }

  // Push-pull from here: the pins prove themselves first
  sw_walk_t k;
  CHECK(sw_prepare(&k, &w, false) == SW_OK, "pin proof failed");
  if (w.nstages && w.stage[0].flags & SW_SF_SYNC)
    k.pos = 0; // the finder's own phase while the keys are learnt
  map_keys(&w, &k);
  if (e->rows && w.nkeys) {
    // What the program's timing check sees: rows switched faster than
    // their supply comes up and dies away read wrong at rest; 200 us (20
    // steps of 10) reads like the finder's 1 ms. A scan of every key is then
    // five row settles long.
    uint16_t s[SW_MAX_KEYS], v[SW_MAX_KEYS];
    uint8_t idx[SW_MAX_KEYS];
    sort_sites(&w, s, idx);
    int worst[2] = {0, 0};
    uint32_t took = 0;
    static const uint8_t try10[2] = {5, 20};
    for (int t = 0; t < 2; t++) {
      w.stage[0].settle_us = try10[t];
      for (int r = 0; r < 2; r++) {
        const uint32_t t0 = now_us;
        sw_read(&k, s, w.nkeys, v);
        took = now_us - t0;
      }
      for (uint8_t j = 0; j < w.nkeys; j++) {
        const int d = abs((int)v[j] - (int)w.key_rest[idx[j]]);
        worst[t] = d > worst[t] ? d : worst[t];
      }
    }
    w.stage[0].settle_us = SW_ROW_SETTLE;
    printf("  rows at 50 us: worst %d; at 200 us: worst %d, %u us a scan\n",
           worst[0], worst[1], took);
    CHECK(worst[0] > 200 && worst[1] <= 40 && took == 5 * 200,
          "row settle: 50 us worst %d, 200 us worst %d (%u us)", worst[0],
          worst[1], took);
  }
  snprintf(w.name, sizeof(w.name), "%s", e->b->name);
  sw_seal(&w);
  CHECK(sw_validate(&w) == SW_OK, "block refused: %u", sw_validate(&w));

  // Power cycle(s): proof again, phase sync if needed, every key reads
  for (int cycle = 0; cycle < 3; cycle++) {
    tests += drive_tests;
    fights += brief_fights;
    reset_chip(e->b);
    if (w.nstages && w.stage[0].flags & SW_SF_SYNC)
      fake_set_phase(cycle * 5 + 3);
    CHECK(sw_prepare(&k, &w, false) == SW_OK, "power-up proof failed");
    CHECK(sw_sync(&k) == SW_OK, "phase sync failed (cycle %d)", cycle);
    uint16_t s[SW_MAX_KEYS], v0[SW_MAX_KEYS], v1[SW_MAX_KEYS];
    uint8_t idx[SW_MAX_KEYS];
    sort_sites(&w, s, idx);
    sw_read(&k, s, w.nkeys, v0);
    int wrong = 0;
    for (uint8_t j = 0; j < w.nkeys; j += 7) {
      // the key at sorted slot j: which physical key? press them one by one
      int moved = -1;
      for (int key = 0; key < board->nkeys && moved < 0; key++) {
        press[key] = 100;
        sw_read(&k, s, w.nkeys, v1);
        press[key] = 0;
        if (sw_value(&w, v1[j]) > sw_value(&w, v0[j]) + 250)
          moved = key;
      }
      if (moved < 0)
        wrong++;
    }
    CHECK(wrong == 0, "cycle %d: %d keys did not read after power-up", cycle,
          wrong);
  }
  CHECK(contention == 0 && forbidden == 0, "scan: contention %d forbidden %d",
        contention, forbidden);
  CHECK(fake_row_pushed == 0, "a row switch driven %d times", fake_row_pushed);
  tests += drive_tests;
  fights += brief_fights;
  if (!e->drive || e->rows)
    CHECK(e->drive || (tests == 0 && fights == 0),
          "drive tests %d, brief fights %d", tests, fights);
  else
    printf("  all told: %d drive tests, %d brief fights\n", tests, fights);
  CHECK(!e->no_fights || fights == 0, "%d brief fights", fights);
  // The scan proves a drive-tested plan by drive tests at every power-up
  CHECK(!(w.src.flags & SW_SRCF_DRIVEN) || tests > 0, "never drive-tested");
}

// A row power stage is only ever pulled, so it needs no proof: only a
// one-hot stage may say so (a binary stage would be driven unproved)
static void power_rule(void) {
  printf("== row power flag\n");
  reset_chip(&board_ryrows);
  static sw_wiring_t t;
  memset(&t, 0, sizeof(t));
  t.nstages = 1;
  sw_stage_t *s = &t.stage[0];
  memset(s, SW_NONE, sizeof(*s));
  s->kind = SW_STAGE_ONE_HOT;
  s->flags = SW_SF_POWER;
  s->states = s->npins = 2;
  s->settle_us = 20;
  s->skip = s->flush = 0;
  s->pins[0] = 32 + 6;
  s->pins[1] = 32 + 7;
  t.src.kind = SW_SRC_ADC;
  t.src.ninputs = 1;
  t.src.ch[0] = 2;
  CHECK(sw_validate_scan(&t, NULL) == SW_OK && sw_settle_us(&t, s) == 200 &&
            sw_prove(&t) == SW_OK,
        "one-hot row power stage: valid, 200 us, needs no proof");
  s->kind = SW_STAGE_BINARY;
  s->states = 4;
  CHECK(sw_validate_scan(&t, NULL) == SW_E_STAGE, "binary stage with the flag");
  s->kind = SW_STAGE_ONE_HOT;
  s->states = 2;
  s->flags = 0;
  CHECK(sw_prove(&t) == SW_E_PROOF, "the same pins as plain lines: no proof");
}

int main(void) {
  srand(7);
  power_rule();
  const expect_t cases[] = {
      {&board_ry, {SW_STAGE_COUNTER, SW_STAGE_BINARY, 0}, 0, 1, false, false, false},
      {&board_rypower, {SW_STAGE_COUNTER, SW_STAGE_BINARY, 0}, 1, 1, false, false, false},
      {&board_v2, {SW_STAGE_BINARY, 0, 0}, 0, 9, false, false, false},
      {&board_keychron, {SW_STAGE_SHIFT, 0, 0}, 1, 6, false, false, false},
      {&board_v1, {SW_STAGE_ONE_HOT, 0, 0}, 0, 5, false, false, false},
      {&board_woot80, {SW_STAGE_BINARY, 0, 0}, 6, 6, false, false, false},
      {&board_bank, {SW_STAGE_ONE_HOT, SW_STAGE_BINARY, 0}, 0, 1, false, false, false},
      {&board_noreset, {SW_STAGE_COUNTER, SW_STAGE_BINARY, 0}, 0, 1, false, false, false},
      {&board_nuphy, {SW_STAGE_BINARY, 0, 0}, 0, 12, false, false, false},
      {&board_he16, {SW_STAGE_BINARY, 0, 0}, 0, 2, false, false, false},
      // Attack Shark X68 HE: the select pins only move push-pull. With the
      // weak pulls alone the finder must not get there (nor drive anything)
      {&board_rydrive, {0, 0, 0}, 0, 0, false, true, false},
      // ... allowed to drive drive-tested pins: PA8 power (weak hold), one
      // 8:1 select PC6..PC8 over nine inputs
      {&board_rydrive, {SW_STAGE_BINARY, 0, 0}, 1, 9, true, false, false},
      // The X68 HE as its latest report suggests: the select on ADC pins
      // PA1 PA4 PA5 held low by resistors, PC6..PC13 held but unconnected,
      // PA0 PA3 PC3 toggled by another chip (never driven: they are not
      // quiet). Weak pulls: one select position (9 sites) only
      {&board_rydriveadc, {0, 0, 0}, 0, 0, false, true, false},
      {&board_rydriveadc, {SW_STAGE_BINARY, 0, 0}, 1, 9, true, false, true},
      // ... with one multiplexer output resting on a grounded channel: it
      // passes the drive check but must end up an input, not a select
      {&board_rymuxgnd, {SW_STAGE_BINARY, 0, 0}, 1, 9, true, false, true},
      // ... with sensors that drift and jump for ~20 ms after the supply
      // comes on (never dropped as busy) and select pins whose ADC keeps
      // part of the last channel's charge
      {&board_rysettle, {SW_STAGE_BINARY, 0, 0}, 1, 9, true, false, true},
      // A counter whose reset and clock are ADC pins held low by resistors:
      // found only when driving is allowed
      {&board_rycountadc, {0, 0, 0}, 0, 0, false, true, false},
      {&board_rycountadc, {SW_STAGE_COUNTER, SW_STAGE_BINARY, 0}, 0, 1, true,
       false, false},
      // The X68 HE as its board shows it: no multiplexer, one power switch
      // per row (PC6..PC9, PA8: each wakes its row from nothing), 15 shared
      // column inputs. The weak pulls find it all; driving allowed changes
      // nothing (no pin needs it, the row switches are never driven)
      {&board_ryrows, {SW_STAGE_ONE_HOT, 0, 0}, 0, 15, false, false, false, true},
      {&board_ryrows, {SW_STAGE_ONE_HOT, 0, 0}, 0, 15, true, false, true, true},
  };
  for (size_t i = 0; i < sizeof(cases) / sizeof(cases[0]); i++)
    run(&cases[i]);
  printf("%d checks, %d failures\n", checks, failures);
  return failures != 0;
}
