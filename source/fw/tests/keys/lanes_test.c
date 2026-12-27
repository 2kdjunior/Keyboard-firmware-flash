/*
 * PC test of the two keyboard lanes (include/soul_lanes.h, src/hid.c,
 * src/soul_lanes.c): random typing against a pretend PC that polls both
 * keyboards once per 125 us, and what Windows makes of the two (one key
 * state, the last report that changed a key wins). Whatever the PC does with
 * lane 2 (never takes it, stops in the middle, starts again, sleeps, goes
 * back to the BIOS), no key may be lost or stay down. Run by run.sh.
 */
#include "commands.h"
#include "common.h"
#include "eeconfig.h"
#include "hid.h"
#include "keycodes.h"
#include "keys_fake.h"
#include "soul.h"
#include "soul_lanes.h"
#include "tusb.h"
#include "usb_descriptors.h"
#include "wear_leveling.h"

void tud_mount_cb(void);
void tud_hid_set_protocol_cb(uint8_t instance, uint8_t protocol);

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int checks, failures;
#define CHECK(cond, ...)                                                       \
  do {                                                                         \
    checks++;                                                                  \
    if (!(cond)) {                                                             \
      failures++;                                                              \
      if (failures < 30) {                                                     \
        printf("FAIL %s:%d: ", __FILE__, __LINE__);                            \
        printf(__VA_ARGS__);                                                   \
        printf("\n");                                                          \
      }                                                                        \
    }                                                                          \
  } while (0)

static uint32_t rng = 1;
static uint32_t rnd(uint32_t n) {
  rng ^= rng << 13;
  rng ^= rng >> 17;
  rng ^= rng << 5;
  return rng % n;
}

//--------------------------------------------------------------------+
// The PC
//--------------------------------------------------------------------+
#define CODES 168 // 0..159 keys by HID keycode, 160..167 modifiers
static bool lane_down[2][CODES]; // each keyboard's last report
static bool win[CODES];          // Windows' key state
static int presses[CODES], releases[CODES], seen_on[2][CODES];
static uint32_t at_us[2]; // when each lane is polled inside a microframe
static bool poll1 = true, poll2 = true; // the PC asks that keyboard
static uint32_t last_frame;
static int reports[2], same_frame;
static int order_n;
static struct {
  int code;
  bool down;
  uint32_t frame;
} order[4096];

static void pc_report(int lane, const uint8_t *r, int len) {
  reports[lane]++;
  for (int c = 0; c < CODES; c++) {
    const bool d = c >= 160 ? r[0] >> (c - 160) & 1
                : len > 8 ? r[8 + c / 8] >> (c % 8) & 1
                          : c && memchr(&r[2], c, 6) != NULL; // boot protocol
    if (d == lane_down[lane][c])
      continue;
    lane_down[lane][c] = d;
    seen_on[lane][c] += d;
    if (win[c] != d) {
      win[c] = d;
      (d ? presses : releases)[c]++;
      if (order_n < 4096) {
        order[order_n].code = c;
        order[order_n].down = d;
        order[order_n++].frame = fake_us / 125;
      }
    }
  }
}

static void pc_forget(void) {
  memset(lane_down, 0, sizeof(lane_down));
  memset(win, 0, sizeof(win));
}

static void pc_poll(int lane) {
  if (lane == 0 && poll1 && fake_kb_len) {
    const int len = fake_kb_len;
    fake_host_take();
    pc_report(0, fake_host_kb, len);
  } else if (lane == 1 && poll2 && fake_l2_len) {
    fake_host_take2();
    pc_report(1, fake_host_l2, 28);
  }
}

// One microsecond of the PC, the main loop every `loop_us`
static uint32_t loop_us = 28;
static void run(uint32_t us) {
  while (us--) {
    fake_us++;
    if (!fake_suspended)
      for (int l = 0; l < 2; l++)
        if (fake_us % 125 == at_us[l])
          pc_poll(l);
    if (fake_us % loop_us == 0) {
      fake_usb_task();
      hid_task();
      command_task();
    }
  }
}

//--------------------------------------------------------------------+
// The keyboard
//--------------------------------------------------------------------+
static bool finger[CODES];
static int taps[CODES];

static uint8_t kc_of[CODES];

static int code_of(uint8_t kc) {
  const uint32_t hid = keycode_to_hid[kc];
  const bool modifier = kc >= KC_LEFT_CTRL && kc <= KC_RIGHT_GUI;
  const int c = modifier ? 160 + __builtin_ctz(hid) : (int)hid;
  kc_of[c] = kc;
  return c;
}
static void key(uint8_t kc, bool down) {
  finger[code_of(kc)] = down;
  taps[code_of(kc)] += down;
  if (down)
    hid_keycode_add(kc);
  else
    hid_keycode_remove(kc);
}
static void counts_clear(void) {
  memset(presses, 0, sizeof(presses));
  memset(releases, 0, sizeof(releases));
  memset(seen_on, 0, sizeof(seen_on));
  memset(taps, 0, sizeof(taps));
  memset(reports, 0, sizeof(reports));
  order_n = 0;
}
static int stuck(void) {
  int n = 0;
  for (int c = 0; c < CODES; c++)
    n += win[c] != finger[c];
  return n;
}
static void all_up(void) {
  for (int c = 0; c < CODES; c++)
    if (finger[c])
      key(kc_of[c], false);
  hid_send_reports();
  run(40000);
}

static void plug_in(bool two) {
  fake_kb_instant = false;
  fake_mounted = true;
  fake_suspended = false;
  fake_l2_there = two;
  fake_l2_len = fake_kb_len = 0;
  fake_usb_task();
  memset(finger, 0, sizeof(finger));
  pc_forget();
  tud_mount_cb();
}

static const uint8_t keys[] = {KC_W, KC_A, KC_S,     KC_D,          KC_Q,
                               KC_E, KC_R, KC_F,     KC_SPACE,      KC_1,
                               KC_2, KC_G, KC_LEFT_SHIFT, KC_LEFT_CTRL};

// Random presses and releases, `ms` long, gaps from `gap` us. A key moves
// again only after 300 us (closer, one report covers both, as on one lane).
static uint32_t moved[CODES], again_us = 300;
static void type(uint32_t ms, uint32_t gap) {
  const uint32_t end = fake_us + ms * 1000;
  while ((int32_t)(end - fake_us) > 0) {
    const uint8_t kc = keys[rnd(sizeof(keys))];
    const int c = code_of(kc);
    if (fake_us - moved[c] > again_us) {
      moved[c] = fake_us;
      key(kc, !finger[c]);
      hid_send_reports();
    }
    run(rnd(gap));
  }
}

static void check_exact(const char *what) {
  int bad = 0, both = 0;
  for (int c = 0; c < CODES; c++) {
    bad += presses[c] != taps[c];
    both += seen_on[0][c] && seen_on[1][c];
  }
  CHECK(!bad, "%s: %d keys with lost or extra presses", what, bad);
  CHECK(!both, "%s: %d keys on both keyboards", what, both);
  CHECK(!stuck(), "%s: %d keys wrong at the end", what, stuck());
}

int main(void) {
  memset(flashmem, 0xFF, FLASH_SIZE);
  wear_leveling_init();
  eeconfig_init();
  soul_init();
  hid_init();
  command_init();
  CHECK(!soul_lanes_wanted(), "off by default");

  const int W = code_of(KC_W), A = code_of(KC_A), S = code_of(KC_S),
            D = code_of(KC_D);

  // 1. One keyboard: lane 2 is not there
  at_us[0] = 3, at_us[1] = 5;
  plug_in(false);
  counts_clear();
  type(3000, 400);
  all_up();
  CHECK(hid_lane2_state == LANE2_NONE, "one keyboard: no lane 2");
  CHECK(reports[1] == 0, "one keyboard: nothing on lane 2");
  check_exact("one keyboard");

  // 2. Two lanes, polled one right after the other, and spread out, lane 2
  // first as well; slow and fast main loops
  static const uint32_t at[][2] = {{3, 5}, {5, 3}, {3, 65}, {100, 20}};
  for (uint32_t i = 0; i < 4; i++)
    for (loop_us = 7; loop_us < 300; loop_us *= 6) {
      at_us[0] = at[i][0], at_us[1] = at[i][1];
      plug_in(true);
      run(2000);
      CHECK(hid_lane2_state == LANE2_USED, "lane 2 in use once taken");
      counts_clear();
      type(3000, 400);
      all_up();
      check_exact("two lanes");
      CHECK(hid_lane2_drops == 0, "two lanes: never dropped");
      CHECK(seen_on[0][W] && seen_on[0][A] && seen_on[1][S] && seen_on[1][D],
            "W A on lane 1, S D on lane 2");
      for (int c = 160; c < CODES; c++)
        CHECK(!seen_on[1][c], "modifiers on lane 1 only");
    }
  loop_us = 28;

  // 3. A and D changed at one moment reach the PC in one microframe; two
  // changes 40 us apart too (on one lane the second waits for the next poll)
  at_us[0] = 3, at_us[1] = 5;
  for (int two = 0; two < 2; two++) {
    plug_in(two);
    run(2000);
    int same = 0, n = 200;
    for (int i = 0; i < n; i++) {
      run(1000 + rnd(125));
      while (fake_us % 125 < 10 || fake_us % 125 > 60)
        run(1);
      counts_clear();
      key(KC_A, !finger[A]);
      hid_send_reports();
      run(40);
      key(KC_D, !finger[D]);
      hid_send_reports();
      run(600);
      same += order_n == 2 && order[0].frame == order[1].frame;
    }
    printf("A, then D 40 us later: in the same microframe %d of %d (%s)\n",
           same, n, two ? "two lanes" : "one lane");
    CHECK(two ? same == n : same == 0, "same microframe: %d", same);
    all_up();
  }

  // 4. Shift and a letter of lane 2 pressed together: Shift first, also when
  // the PC polls lane 2 first
  for (int i = 0; i < 2; i++) {
    at_us[0] = 60, at_us[1] = i ? 3 : 90;
    plug_in(true);
    run(2000);
    for (int j = 0; j < 200; j++) {
      counts_clear();
      key(KC_LEFT_SHIFT, true);
      key(KC_D, true);
      hid_send_reports();
      run(1000 + rnd(125));
      CHECK(order_n == 2 && order[0].code == 161 && order[1].code == D,
            "Shift before the letter");
      key(KC_LEFT_SHIFT, false);
      key(KC_D, false);
      hid_send_reports();
      run(1000 + rnd(125));
    }
  }

  // 5. The PC never takes lane 2 (no driver for it): all on lane 1
  at_us[0] = 3, at_us[1] = 5;
  poll2 = false;
  plug_in(true);
  counts_clear();
  type(3000, 400);
  all_up();
  CHECK(hid_lane2_state == LANE2_PROBE, "never taken: not in use");
  check_exact("lane 2 never taken");

  // 6. It stops taking lane 2 while playing, and starts again
  // (a key moves once in 7 ms here: a report the PC does not take is noticed
  // after 5 to 6 ms, and one lane has one press for what happened meanwhile)
  int drops = 0;
  again_us = 7000;
  for (int i = 0; i < 400; i++) {
    poll2 = true;
    if (hid_lane2_drops >= SOUL_LANE2_DROPS || i % 7 == 0) {
      plug_in(true);
      run(2000);
    }
    const uint8_t before = hid_lane2_drops;
    counts_clear();
    type(5, 400);
    poll2 = false;
    type(5 + rnd(20), 400);
    run(8000);
    drops += hid_lane2_drops - before;
    // Lane 2 is dead for good here: Windows has every key as the fingers do
    if (hid_lane2_state != LANE2_USED)
      CHECK(!stuck(), "stopped: %d keys wrong", stuck());
    int lost = 0;
    for (int c = 0; c < CODES; c++)
      lost += taps[c] > presses[c];
    if (hid_lane2_state != LANE2_USED)
      CHECK(!lost, "stopped: %d keys lost a press", lost);
    poll2 = true;
    type(5, 400);
    run(8000);
    CHECK(!stuck(), "started again: %d keys wrong", stuck());
    CHECK(hid_lane2_drops >= SOUL_LANE2_DROPS ||
              hid_lane2_state == LANE2_USED,
          "started again: in use");
    all_up();
    CHECK(!stuck(), "started again, all up: %d keys wrong", stuck());
  }
  printf("lane 2 stopped %d times while playing\n", drops);
  CHECK(drops > 200, "the drops happened (%d)", drops);

  again_us = 300;

  // 7. The whole PC stops for 20 ms: lane 2 is not the one to blame for ever
  plug_in(true);
  run(2000);
  type(20, 200);
  poll1 = poll2 = false;
  type(20, 200);
  poll1 = poll2 = true;
  run(8000);
  CHECK(!stuck(), "a PC that stalled: %d keys wrong", stuck());
  all_up();
  CHECK(!stuck() && hid_lane2_state == LANE2_USED, "... and lane 2 is back");

  // 8. Asleep with keys held, some let go meanwhile
  for (int i = 0; i < 100; i++) {
    plug_in(true);
    run(2000);
    type(10, 300);
    fake_suspended = true;
    type(20, 300);
    CHECK(hid_lane2_state == LANE2_PROBE, "asleep: lane 2 not in use");
    fake_suspended = false;
    run(8000);
    CHECK(!stuck(), "awake again: %d keys wrong", stuck());
    all_up();
    CHECK(!stuck() && hid_lane2_state == LANE2_USED, "... all up");
  }

  // 9. Boot protocol: everything in lane 1's 8 bytes (the 6-key list)
  plug_in(true);
  run(2000);
  key(KC_D, true);
  hid_send_reports();
  run(1000);
  CHECK(lane_down[1][D], "D is down on lane 2");
  fake_protocol = 0;
  tud_hid_set_protocol_cb(USB_ITF_KEYBOARD, 0);
  run(2000);
  CHECK(hid_lane2_state == LANE2_PROBE && fake_host_kb[2] == D,
        "boot protocol: D is in lane 1's list (%d)", fake_host_kb[2]);
  CHECK(!lane_down[1][D], "... and up on lane 2");
  const int l2_reports = reports[1];
  key(KC_S, true);
  hid_send_reports();
  run(2000);
  CHECK(fake_host_kb[3] == S && reports[1] == l2_reports,
        "boot protocol: S on lane 1 only");
  // ... and a PC that asks late: a tap that is over by then still arrives
  poll1 = false;
  key(KC_A, true), hid_send_reports();
  run(500);
  counts_clear();
  key(KC_W, true), hid_send_reports(), run(200);
  key(KC_W, false), hid_send_reports(), run(200);
  key(KC_D, false), hid_send_reports(), key(KC_D, true), hid_send_reports();
  poll1 = true;
  run(2000);
  const int up_w = code_of(KC_W);
  CHECK(presses[up_w] == 1 && releases[up_w] == 1, "boot protocol, late: W %d down %d up", presses[up_w],
        releases[up_w]);
  CHECK(presses[D] == 1 && releases[D] == 1 && !stuck(), "... D again, %d wrong", stuck());
  for (int round = 0; round < 20; round++) {
    counts_clear();
    for (int i = 0; i < 40; i++) {
      poll1 = !rnd(3);
      const uint8_t kc = keys[rnd(5)];
      key(kc, !finger[code_of(kc)]), hid_send_reports();
      run(rnd(300));
    }
    poll1 = true;
    run(2000);
    CHECK(!stuck(), "boot protocol, now and then: %d keys wrong", stuck());
  }
  fake_protocol = 1;
  tud_hid_set_protocol_cb(USB_ITF_KEYBOARD, 1);
  run(2000);
  CHECK(hid_lane2_state == LANE2_USED, "back from it");
  all_up();
  CHECK(!stuck(), "... all up");

  // 10. The try-out: both lanes at every poll, no key changes, keys go on
  plug_in(true);
  run(2000);
  uint8_t in[64] = {0xBC, 2}, out[64];
  counts_clear();
  CHECK(soul_lanes_command(in, out) && out[4] == 1, "try-out started");
  run(1000000);
  CHECK(order_n == 0, "try-out: no key events (%d)", order_n);
  type(900, 400);
  run(200000);
  in[1] = 0;
  CHECK(soul_lanes_command(in, out) && out[4] == 2, "try-out done");
  printf("try-out: %d and %d reports in 2 s\n", reports[0], reports[1]);
  // (lane 2 waits a poll for each Shift and Ctrl typed meanwhile)
  CHECK(reports[0] > 15900 && reports[1] > 15000, "every poll taken");
  all_up();
  check_exact("typing during the try-out");
  const int after = reports[0];
  run(20000);
  CHECK(reports[0] == after, "quiet after it");

  // ... and what the interrupt counts (cycles, 216 in a microsecond)
  in[1] = 2;
  soul_lanes_command(in, out);
  for (uint32_t f = 0; f < 16000; f++) {
    const uint32_t t = f * 27000u;
    soul_lanes_irq(SOUL_LANES_IRQ_SOF, t);
    if (f % 4 == 3) // lane 2 first, one microframe in four
      soul_lanes_irq(SOUL_LANES_IRQ_2, t + 100);
    soul_lanes_irq(SOUL_LANES_IRQ_1, t + 432);
    if (f % 4 != 3 && f % 100)
      soul_lanes_irq(SOUL_LANES_IRQ_2, t + 432 + 2160);
  }
  fake_us += 2000000;
  soul_lanes_task();
  in[1] = 0;
  soul_lanes_command(in, out);
  uint32_t w[12];
  memcpy(w, &out[8], sizeof(w));
  CHECK(out[4] == 2 && out[5] == 216 && w[0] == 2000, "ran 2000 ms (%u)", w[0]);
  CHECK(w[1] == 16000 && w[2] == 16000 - 160, "taken %u %u", w[1], w[2]);
  CHECK(w[3] == 4000, "lane 2 first in %u", w[3]);
  CHECK(w[4] == 332 && w[5] == 2160 && w[7] == 16000 - 160,
        "between the lanes: %u to %u, %u times", w[4], w[5], w[7]);
  CHECK(w[8] == 432 && w[9] == 432 && w[11] == 16000 && w[10] == 432 * 16000u,
        "lane 1 after the start: %u to %u", w[8], w[9]);

  // 11. The setting: rate and lanes in one, one USB reconnect
  memset(in, 0, sizeof(in));
  in[0] = 0xBC, in[1] = 1, in[2] = 1;
  fake_disconnects = fake_connects = 0;
  command_enqueue(in, 64);
  run(200000);
  CHECK(soul_settings->two_lanes == 1 && soul_lanes_wanted(), "set on");
  CHECK(fake_connects == 1 && fake_disconnects > 0, "one reconnect");
  in[2] = 1, in[3] = 1;
  CHECK(!soul_lanes_command(in, out), "two lanes at 4000 Hz: refused");
  in[2] = 0, in[3] = 2;
  CHECK(soul_lanes_command(in, out) && !soul_lanes_wanted() &&
            eeconfig->options.poll_slower == 2,
        "2000 Hz, one lane");
  in[2] = 1, in[3] = 0;
  CHECK(soul_lanes_command(in, out) && soul_lanes_wanted() &&
            eeconfig->options.poll_slower == 0,
        "on again, at 8000 Hz");
  run(200000);

  // 12. A PC that talks but does not set it up: one lane after 3 s, and
  // remembered when it does set that up; not when it stays away
  for (int sets_up = 0; sets_up < 2; sets_up++) {
    in[2] = 1;
    soul_lanes_command(in, out);
    run(200000);
    fake_mounted = false;
    fake_connects = 0;
    run(2900000);
    CHECK(soul_lanes_wanted() && !fake_connects, "2.9 s: still trying");
    run(400000);
    CHECK(!soul_lanes_wanted() && fake_connects == 1, "3.3 s: one lane");
    run(sets_up ? 300000 : 6000000);
    CHECK(fake_connects == 1, "once");
    fake_mounted = true;
    run(10000);
    CHECK(soul_settings->two_lanes == (sets_up ? 2 : 1), "remembered: %d",
          soul_settings->two_lanes);
    CHECK(!soul_lanes_wanted(), "one lane until it is asked for again");
  }
  printf("lanes: %d checks, %d failed\n", checks, failures);
  return failures ? 1 : 0;
}
