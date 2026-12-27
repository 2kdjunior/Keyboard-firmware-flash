// Round 9 (keys_test.c includes it): the reply that starts empty, the boot
// protocol's 6-key list with a slow host, and the quiet profile switch.
#pragma once

void tud_mount_cb(void);
void tud_hid_set_protocol_cb(uint8_t instance, uint8_t protocol);

// A reply never has bytes of the one before it
static uint8_t reply[64];
static void ask(uint8_t id, uint8_t a, uint8_t b) {
  uint8_t p[64] = {id, a, b};
  command_enqueue(p, 64);
  command_task();
  memcpy(reply, fake_raw, 64);
  tick(1);
}
static int filled(int from) {
  int n = 0;
  for (int i = from; i < 64; i++)
    n += reply[i] != 0;
  return n;
}
static void test_r9_reply_empty(void) {
  boot();
  uint8_t km[NUM_KEYS];
  memset(km, KC_W, sizeof(km));
  EECONFIG_WRITE(profiles[0].keymap[0], km);
  const uint8_t after[][3] = {{0xEE, 0, 0}, {0xD5, 0, 0}, {0xD5, 9, 0}, {0xB0, 9, 0}, {0xB0, 0, 0}, {0xD6, 1, 0},
                              {0xD6, 2, 0}, {0xD6, 3, 0}, {0xD6, 0, 255}};
  for (unsigned i = 0; i < sizeof(after) / sizeof(after[0]); i++) {
    ask(COMMAND_GET_KEYMAP, 0, 0); // 63 bytes of W
    CHECK(filled(1) == 63, "r9 reply: the keymap fills it (%d)", filled(1));
    ask(after[i][0], after[i][1], after[i][2]);
    CHECK(!filled(1), "r9 reply: %02X %u after it has %d old bytes", after[i][0], after[i][1], filled(1));
  }
  // Stop: known, and OK though nothing runs; 3 and up are refused
  ask(0xD6, 2, 0);
  CHECK(reply[0] == 0xD6, "r9 0xD6 stop is OK with nothing to stop");
  ask(0xD6, 3, 0);
  CHECK(reply[0] == COMMAND_UNKNOWN, "r9 0xD6 3 refused");
  boot();
}

// The keys a host has down after a report: from the bitmap, or in boot
// protocol from the 6-key list
static uint8_t slow_bits[21];
static void slow_report(int len) {
  uint8_t bits[21] = {fake_host_kb[0]};
  if (len > 8)
    memcpy(&bits[1], &fake_host_kb[8], 20);
  else
    for (int i = 2; i < 8; i++)
      if (fake_host_kb[i]) {
        const uint8_t c = fake_host_kb[i];
        CHECK(!(bits[1 + c / 8] >> (c & 7) & 1), "r9 boot: a key twice in the list");
        bits[1 + c / 8] |= (uint8_t)(1 << (c & 7));
      }
  memcpy(slow_bits, bits, sizeof(bits));
}
static bool slow_has(uint8_t kc) {
  const uint16_t h = keycode_to_hid[kc];
  return slow_bits[1 + h / 8] >> (h & 7) & 1;
}
static void protocol(uint8_t p) {
  fake_protocol = p;
  tud_hid_set_protocol_cb(0, p);
}
// One poll: true = the host got a report
static bool slow_poll(void) {
  const int len = fake_kb_len;
  if (!len)
    return false;
  fake_host_take();
  slow_report(len);
  fake_usb_task();
  hid_task();
  return true;
}
static void slow_start(uint8_t p) {
  boot();
  while (slow_poll())
    ;
  fake_kb_instant = false;
  protocol(p);
  tud_mount_cb();
  while (slow_poll())
    ;
}
static void slow_key(uint8_t kc, bool down) {
  down ? hid_keycode_add(kc) : hid_keycode_remove(kc);
  hid_send_reports();
}

// The same random keys (up to 5 letters and 2 modifiers) for a host in report
// protocol, one in boot protocol and one that changes between them, polled now
// and then: every report has to say the same.
#define SLOW_MAX 6000
static uint8_t slow_log[3][SLOW_MAX][21];
static int slow_random(int mode, uint32_t seed) {
  static const uint8_t kc[] = {KC_A, KC_W, KC_S, KC_D, KC_ENTER, KC_LEFT_SHIFT, KC_RIGHT_CTRL};
  bool down[sizeof(kc)] = {0};
  int n = 0;
  slow_start(mode == 1 ? 0 : 1);
  uint32_t r = seed, p = 7;
  for (int step = 0; step < 6000; step++) {
    r = r * 1664525u + 1013904223u;
    const uint32_t k = (r >> 16) % sizeof(kc);
    slow_key(kc[k], down[k] = !down[k]);
    if (mode == 2) {
      p = p * 1664525u + 1013904223u;
      if (!((p >> 20) % 5))
        protocol(p >> 28 & 1);
    }
    if (!((r >> 24) % 3) && slow_poll() && n < SLOW_MAX)
      memcpy(slow_log[mode][n++], slow_bits, 21);
  }
  for (unsigned k = 0; k < sizeof(kc); k++)
    if (down[k])
      slow_key(kc[k], false);
  while (slow_poll())
    if (n < SLOW_MAX)
      memcpy(slow_log[mode][n++], slow_bits, 21);
  int left = 0;
  for (int i = 0; i < 21; i++)
    left |= slow_bits[i];
  CHECK(!left, "r9 boot: keys down at the end (mode %d)", mode);
  return n;
}

static void test_r9_boot_taps(void) {
  // The outside audit's F7: A waits for the host, W goes down and up
  for (int boot_mode = 0; boot_mode < 2; boot_mode++) {
    slow_start(boot_mode ? 0 : 1);
    slow_key(KC_A, true);
    slow_key(KC_W, true), slow_key(KC_W, false);
    bool w[3] = {0};
    int n = 0;
    while (n < 3 && slow_poll())
      w[n++] = slow_has(KC_W);
    CHECK(n == 3 && !w[0] && w[1] && !w[2], "r9 %s protocol: W is %d %d %d in %d reports (0 1 0)",
          boot_mode ? "boot" : "report", w[0], w[1], w[2], n);
    CHECK(slow_has(KC_A), "r9 A is still down");
    // Let go and pressed again while a report waits: up, then down
    slow_key(KC_S, true);
    slow_key(KC_A, false), slow_key(KC_A, true);
    slow_poll();
    slow_poll();
    const bool up = !slow_has(KC_A) && slow_has(KC_S);
    slow_poll();
    CHECK(up && slow_has(KC_A) && slow_has(KC_S), "r9 mode %d: A up and down again", boot_mode);
    // Shift with a letter, all over before the host asks: both arrive
    slow_key(KC_D, true);
    slow_key(KC_LEFT_SHIFT, true), slow_key(KC_W, true), slow_key(KC_W, false), slow_key(KC_LEFT_SHIFT, false);
    slow_poll();
    slow_poll();
    CHECK(slow_has(KC_W) && slow_bits[0] == 2, "r9 mode %d: Shift + W (%02X)", boot_mode, slow_bits[0]);
    slow_poll();
    CHECK(!slow_has(KC_W) && !slow_bits[0], "r9 mode %d: ... and up", boot_mode);
    CHECK(!slow_poll(), "r9 mode %d: no report more than that", boot_mode);
    slow_key(KC_A, false), slow_key(KC_S, false), slow_key(KC_D, false);
  }
  // Six-key order and rollover: with nothing waiting the list is as it was
  slow_start(0);
  static const uint8_t six[] = {KC_F, KC_E, KC_D, KC_C, KC_B, KC_A};
  for (int i = 0; i < 6; i++) {
    slow_key(six[i], true), slow_poll();
    for (int j = 0; j <= i; j++)
      CHECK(fake_host_kb[2 + j] == keycode_to_hid[six[j]], "r9 boot order: key %d of %d", j, i + 1);
  }
  // A 7th pushes the oldest out; a tap of it while a report waits too, and
  // the ones held stay in the list
  slow_key(KC_LEFT_SHIFT, true);
  slow_key(KC_W, true), slow_key(KC_W, false);
  slow_poll();
  slow_poll();
  bool all = slow_has(KC_W) && !slow_has(KC_F);
  for (int i = 1; i < 6; i++)
    all &= slow_has(six[i]);
  CHECK(all, "r9 rollover: W in, F out, the other five stay");
  slow_poll();
  all = !slow_has(KC_W) && !slow_has(KC_F);
  for (int i = 1; i < 6; i++)
    all &= slow_has(six[i]) && fake_host_kb[1 + i] == keycode_to_hid[six[i]];
  CHECK(all, "r9 rollover: W up again, the five in their order");
  CHECK(!slow_poll(), "r9 rollover: nothing more to say");
  slow_key(KC_LEFT_SHIFT, false);
  for (int i = 0; i < 6; i++)
    slow_key(six[i], false);

  int reports = 0;
  for (uint32_t seed = 1; seed <= 20; seed++) {
    const int n = slow_random(0, seed);
    reports += n;
    for (int mode = 1; mode < 3; mode++) {
      const int m = slow_random(mode, seed);
      CHECK(m == n && !memcmp(slow_log[0], slow_log[mode], (size_t)n * 21),
            "r9 %s, seed %u: other reports than in report protocol (%d and %d)",
            mode == 1 ? "boot protocol" : "protocol changes", seed, m, n);
    }
  }
  printf("r9 slow host: %d reports compared between the protocols\n", reports);
  fake_kb_instant = true;
  protocol(1);
  boot();
}

// 0xB0 with in [2] = 1: the switch without the number's light
static bool number_lit(void) {
  uint8_t rgb[3];
  bool lit = false;
  for (int k = 0; k < NUM_KEYS; k++)
    lit |= soul_live_paint((uint8_t)k, rgb);
  return lit && soul_live_lit();
}
static void test_r9_quiet_profile(void) {
  boot();
  soul_live_init();
  for (int k = 0; k < 4; k++)
    setkm(0, 20 + k, (uint8_t)(KC_1 + k)), setkm(1, 20 + k, (uint8_t)(KC_1 + k)),
        setkm(2, 20 + k, (uint8_t)(KC_1 + k));
  tick(1500);
  CHECK(!number_lit(), "r9 quiet: dark before");
  CMD(0xB0, 1, 0);
  tick(5);
  CHECK(eeconfig->current_profile == 1 && number_lit(), "r9 quiet: a plain switch lights the number");
  CMD(0xB0, 2, 1);
  tick(5);
  CHECK(eeconfig->current_profile == 2 && !number_lit(), "r9 quiet: this one does not, and ends the one before");
  // Waiting for a key to come up: still quiet, and still said so
  key_matrix[1].is_pressed = true;
  tick(5);
  ask(0xB0, 1, 1);
  CHECK(reply[1] == 2 && reply[2] == 1, "r9 quiet: waits (%u %u)", reply[1], reply[2]);
  tick(1900);
  CHECK(eeconfig->current_profile == 2, "r9 quiet: ... up to 2 s");
  tick(200);
  CHECK(eeconfig->current_profile == 1 && !number_lit(), "r9 quiet: then switches, dark");
  key_matrix[1].is_pressed = false;
  tick(5);
  // The profile it is on already: a light that is on stays on
  CMD(0xB0, 0, 0);
  tick(5);
  CMD(0xB0, 0, 1);
  tick(5);
  CHECK(number_lit(), "r9 quiet: no switch, nothing goes dark");
  tick(1000);
  CHECK(!number_lit(), "r9 quiet: 1 s");
  boot();
}

static void tests_r9(void) {
  test_r9_reply_empty();
  test_r9_boot_taps();
  test_r9_quiet_profile();
}
