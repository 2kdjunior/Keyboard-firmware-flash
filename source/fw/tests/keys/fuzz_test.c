/*
 * Random keys, SOCD pairs, profiles and PC polls through the key path behind
 * the matrix (layout, advanced keys, hid; keys_fake.c is the PC). What has to
 * hold whatever happens:
 *  - no two reports in a row have both keys of an SOCD pair down (their
 *    "both at the bottom" point off)
 *  - a plain key only changes on the PC when it changed under the finger, no
 *    press is lost, and no change reaches the PC before an older one
 *  - with every finger up and the PC polling, nothing stays down
 * Half of the rounds also switch profiles, set the keyboard to sleep and
 * change the SOCD settings with keys held: the first and last rule only.
 *
 *   fuzz_test [rounds [first seed]]
 */
#include "advanced_keys.h"
#include "commands.h"
#include "deferred_actions.h"
#include "eeconfig.h"
#include "hid.h"
#include "keycodes.h"
#include "keys_fake.h"
#include "layout.h"
#include "matrix.h"
#include "soul.h"
#include "wear_leveling.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define KEYS 12  // 0 to 3: two SOCD pairs, the rest plain; 11 a modifier
static const uint8_t code[KEYS] = {KC_A, KC_D, KC_W, KC_S, KC_Q, KC_E,
                                   KC_R, KC_F, KC_1, KC_SPACE, KC_C,
                                   KC_LEFT_SHIFT};
static unsigned long long rng;
static unsigned rnd(unsigned n) {
  rng ^= rng << 13, rng ^= rng >> 7, rng ^= rng << 17;
  return (unsigned)((rng >> 11) % n);
}

static int bad, presses, reports, pair_reports;
static unsigned long long seed;
static bool calm; // no profile switches and the like in this round
static bool on_pc[KEYS];
static int waiting[KEYS]; // changes under the finger the PC has not seen
static int oldest[KEYS];  // the number of the oldest of them
static int newest[KEYS], count;

static bool in_report(const uint8_t *r, int k) {
  if (code[k] == KC_LEFT_SHIFT)
    return r[0] & 2;
  const uint16_t h = keycode_to_hid[code[k]];
  return (r[8 + h / 8] >> (h & 7)) & 1;
}
static void fail(const char *what, int k) {
  if (bad++ < 20)
    printf("FAIL seed %llu%s, change %d, key %d: %s\n", seed,
           calm ? "" : " (switching)", count, k, what);
}

// After every step: a report just handed to USB, against the finger
static bool in_usb;
static int both[2];
static void look_at_usb(void) {
  const bool there = fake_kb_len;
  if (!there || in_usb) {
    in_usb = there;
    return;
  }
  in_usb = true;
  reports++;
  // A tap shorter than one poll goes out as down, then up. So a key pressed
  // and overruled by its other side inside one poll is down together with it
  // for that one report, never for two
  for (int p = 0; p < 2; p++) {
    const bool b = in_report(fake_kb, 2 * p) && in_report(fake_kb, 2 * p + 1);
    both[p] = b ? both[p] + 1 : 0;
    pair_reports += b;
    if (both[p] > 1)
      fail("both keys of an SOCD pair down for two reports", 2 * p);
  }
  int shown = -1; // the newest change this report brings
  bool flip[KEYS];
  for (int k = 4; k < KEYS; k++) {
    flip[k] = in_report(fake_kb, k) != on_pc[k];
    on_pc[k] ^= flip[k];
    if (!calm || !flip[k])
      continue;
    if (!waiting[k])
      fail("changed on the PC, not under the finger", k);
    if (oldest[k] > shown)
      shown = oldest[k];
  }
  for (int k = 4; k < KEYS && calm; k++) {
    if (!flip[k]) {
      if (waiting[k] && oldest[k] < shown)
        fail("a newer change of another key came first", k);
    } else if (waiting[k] & 1) {
      waiting[k] = 0;
    } else if (waiting[k]) {
      waiting[k] = 1; // the last of them follows
      oldest[k] = newest[k];
    }
  }
}

static void poll(void) {
  if (fake_kb_len)
    fake_host_take();
  look_at_usb();
  fake_usb_task();
  look_at_usb();
}

static void look(void) {
#if defined(MATRIX_CHANGE_HOOK)
  if (rnd(4)) {
    layout_column_task();
    look_at_usb();
    return;
  }
#endif
  layout_task();
  look_at_usb();
  hid_task();
  look_at_usb();
}

static void edge(int k, bool down) {
  key_matrix[k].is_pressed = down;
  key_matrix[k].distance = down ? 60 + rnd(195) : 0;
#if defined(MATRIX_CHANGE_HOOK)
  layout_key_changed = true;
#endif
  presses += down;
  count++;
  if (!waiting[k]++)
    oldest[k] = count;
  newest[k] = count;
}

static void pairs(int profile) {
  advanced_key_clear(); // as the commands do
  for (int p = 0; p < 2; p++) {
    advanced_key_t ak = {.layer = 0, .key = (uint8_t)(2 * p),
                         .type = AK_TYPE_NULL_BIND};
    ak.null_bind.secondary_key = (uint8_t)(2 * p + 1);
    ak.null_bind.behavior = (uint8_t)rnd(5);
    EECONFIG_WRITE_N(profiles[profile].advanced_keys[p], &ak, sizeof(ak));
  }
  layout_load_advanced_keys();
}

static void one_round(void) {
  memset(flashmem, 0xFF, FLASH_SIZE);
  memset(key_matrix, 0, sizeof(key_matrix));
  memset(fake_host_kb, 0, sizeof(fake_host_kb));
  memset(on_pc, 0, sizeof(on_pc));
  memset(waiting, 0, sizeof(waiting));
  count = 0, both[0] = both[1] = 0, in_usb = false;
  fake_kb_instant = false;
  wear_leveling_init();
  eeconfig_init();
  soul_init();
  hid_init();
  deferred_action_init();
  advanced_key_init();
  layout_init();
  for (int f = 0; f < 2; f++)
    for (int k = 0; k < KEYS; k++)
      EECONFIG_WRITE_N(profiles[f].keymap[0][k], &code[k], 1);
  pairs(0), pairs(1);
  calm = rnd(2);
  const unsigned pace = 1 + rnd(12);     // how often a key changes
  const unsigned poll_us = rnd(3) ? 125 : 1000;
  uint32_t next = fake_us;
  for (int i = 0; i < 4000; i++) {
    fake_us += 20 + rnd(60);
    if (!rnd(pace)) {
      const int k = (int)rnd(KEYS);
      edge(k, !key_matrix[k].is_pressed);
    }
    if (!rnd(6)) { // deeper or less deep, still held
      const int k = (int)rnd(4);
      if (key_matrix[k].is_pressed)
        key_matrix[k].distance = 60 + rnd(195);
    }
    if (!calm && !rnd(150))
      switch (rnd(4)) {
      case 0: layout_select_profile((uint8_t)rnd(2)); break;
      case 1: pairs((int)rnd(2)); break;
      case 2: fake_suspended = !fake_suspended; break;
      case 3: fake_protocol ^= 1; break;
      }
    look();
    if ((int32_t)(fake_us - next) >= 0) {
      next += poll_us;
      if (rnd(20)) // now and then the PC is late
        poll();
    }
  }
  // Every finger up
  fake_suspended = false;
  for (int k = 0; k < KEYS; k++)
    if (key_matrix[k].is_pressed)
      edge(k, false);
  for (int i = 0; i < 60; i++) {
    fake_us += 500;
    look();
    poll();
  }
  for (int k = 0; k < KEYS; k++) {
    if (in_report(fake_host_kb, k))
      fail("still down with every finger up", k);
    if (calm && k >= 4 && waiting[k])
      fail("a change never reached the PC", k);
  }
  fake_protocol = 1;
}

int main(int argc, char **argv) {
  const int rounds = argc > 1 ? atoi(argv[1]) : 300;
  const unsigned long long first = argc > 2 ? strtoull(argv[2], 0, 10) : 1;
  for (int i = 0; i < rounds; i++) {
    seed = first + (unsigned)i;
    rng = seed * 0x9E3779B97F4A7C15ull | 1;
    one_round();
  }
  printf("fuzz: %d rounds, %d presses, %d reports (%d with a pair overruled inside "
         "one poll), %d failed\n", rounds, presses, reports, pair_reports, bad);
  return bad ? 1 : 0;
}
