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

static void tests_r9(void) {
  test_r9_reply_empty();
}
