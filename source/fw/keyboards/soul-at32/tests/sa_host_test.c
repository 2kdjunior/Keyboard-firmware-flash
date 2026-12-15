/*
 * PC test for Soul AT32 (src/soul_at32.c): the scan engine, the key finder
 * commands and the wiring block, run against pretend AT32F405 keyboards.
 *
 *   cc -DSA_HOST_TEST -I fw/include fw/src/soul_at32.c fw/src/soul_rescue.c \
 *      fw/keyboards/soul-at32/tests/sa_host_test.c \
 *      fw/keyboards/soul-at32/tests/sa_fake_board.c -o /tmp/sa_host_test
 *   /tmp/sa_host_test            # all checks
 *   /tmp/sa_host_test FILE.bin   # check a block written by app/at32block.mjs
 *
 * Every pretend board watches for the two things that must never happen:
 * the firmware driving a pin that something else drives, and the firmware
 * touching a USB / SWD / crystal pin.
 */
#include "sa_fake_board.h"
#include "soul_vendor.h"

#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

void analog_init(void);
void analog_task(void);
uint16_t analog_read(uint8_t key);
void sa_test_reload(void);

int failures, checks;
#define CHECK(cond, ...)                                                       \
  do {                                                                         \
    checks++;                                                                  \
    if (!(cond)) {                                                             \
      failures++;                                                              \
      printf("FAIL %s:%d: ", __FILE__, __LINE__);                              \
      printf(__VA_ARGS__);                                                     \
      printf("\n");                                                            \
    }                                                                          \
  } while (0)

//--------------------------------------------------------------------+
// Command helpers
//--------------------------------------------------------------------+

static uint8_t in[64], out[64];

static bool cmd(void) {
  bool handled = false;
  memset(out, 0, sizeof(out));
  const bool ok = sa_command(in, out, &handled);
  if (!handled) {
    printf("FAIL: command %02X not handled\n", in[0]);
    failures++;
  }
  return ok;
}

static void send_plan(const sa_scan_t *s) {
  const uint8_t *b = (const uint8_t *)s;
  for (uint32_t off = 0; off < sizeof(*s); off += 40) {
    memset(in, 0, sizeof(in));
    in[0] = 0xDD;
    in[1] = (uint8_t)off;
    in[2] = (uint8_t)(sizeof(*s) - off < 40 ? sizeof(*s) - off : 40);
    memcpy(&in[3], b + off, in[2]);
    CHECK(cmd(), "plan chunk");
  }
}

static uint8_t scan_op(uint8_t op, uint8_t a, uint8_t b) {
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = op;
  in[2] = a;
  in[3] = b;
  cmd();
  return out[1];
}

static uint8_t probe(uint8_t pin) {
  memset(in, 0, sizeof(in));
  in[0] = 0xD9;
  in[1] = 1;
  in[2] = pin;
  CHECK(cmd(), "probe");
  return out[2];
}

static bool set_mode(uint8_t pin, uint8_t mode) {
  memset(in, 0, sizeof(in));
  in[0] = 0xDA;
  in[1] = 1;
  in[2] = pin;
  in[3] = mode;
  return cmd();
}

static uint8_t commit(const sa_block_t *b) {
  const uint8_t *p = (const uint8_t *)b;
  for (uint32_t off = 0; off < sizeof(*b); off += 56) {
    memset(in, 0, sizeof(in));
    in[0] = 0xDF;
    in[1] = 1;
    in[2] = (uint8_t)off;
    in[3] = (uint8_t)(off >> 8);
    in[4] = (uint8_t)(sizeof(*b) - off < 56 ? sizeof(*b) - off : 56);
    memcpy(&in[5], p + off, in[4]);
    CHECK(cmd(), "stage chunk");
  }
  memset(in, 0, sizeof(in));
  in[0] = 0xDF;
  in[1] = 2;
  cmd();
  return out[1];
}

static void seal(sa_block_t *b) {
  b->check = sa_fnv1a(b, offsetof(sa_block_t, check));
}

static sa_scan_t ry_scan(bool weak) {
  sa_scan_t s;
  memset(&s, SA_NONE, sizeof(s));
  s.num_addr = 3;
  s.num_hold = 0;
  s.num_inputs = 1;
  s.num_steps = R_COLS;
  s.flags = (uint8_t)(SA_FLAG_INVERT | (weak ? SA_FLAG_WEAK : 0));
  s.settle_us = 5;
  s.step_us = 5;
  s.hold_level = 0;
  s.addr[0] = SA_PIN(2, 6);
  s.addr[1] = SA_PIN(2, 7);
  s.addr[2] = SA_PIN(2, 8);
  s.clock = SA_PIN(0, 5);
  s.reset = SA_PIN(0, 4);
  s.input_ch[0] = 2;
  return s;
}

static void blank_block(sa_block_t *b, const sa_scan_t *s, uint8_t keys) {
  memset(b, 0, sizeof(*b));
  memcpy(b->magic, SA_MAGIC, 8);
  b->size = sizeof(*b);
  b->version = SA_VERSION;
  b->num_keys = keys;
  b->usb_port = SA_USB_FS;
  b->esc_key = 0;
  b->caps_key = b->key_a = b->key_d = b->key_w = b->key_s = SA_NONE;
  b->travel = 700;
  b->scan = *s;
  for (int k = 0; k < SA_MAX_KEYS; k++)
    b->key_site[k] = SA_SITE_NONE;
  strcpy(b->name, "Test board");
}

//--------------------------------------------------------------------+
// Tests
//--------------------------------------------------------------------+

static void test_info_and_pins(void) {
  reset_chip(&board_ry);
  ext[SA_PIN(3, 2)] = 1; // radio IRQ
  ext[SA_PIN(1, 3)] = 0;
  analog_init();
  memset(in, 0, sizeof(in));
  in[0] = 0xD8;
  CHECK(cmd(), "info");
  CHECK(out[1] == SA_VERSION && out[2] == 0, "info: version %u state %u",
        out[1], out[2]);
  CHECK(out[5] == SA_MAX_KEYS, "info: max keys");
  // usable mask: PA11 not usable, PA10 usable
  CHECK(!(out[9 + 11 / 8] & (1 << (11 % 8))), "PA11 must not be usable");
  CHECK(out[9 + 10 / 8] & (1 << (10 % 8)), "PA10 usable");
  CHECK(out[9 + SA_PIN(3, 2) / 8] & (1 << (SA_PIN(3, 2) % 8)), "PD2 usable");
  CHECK(!(out[9 + SA_PIN(3, 3) / 8] & (1 << (SA_PIN(3, 3) % 8))),
        "PD3 not usable");

  CHECK(probe(SA_PIN(2, 6)) == 0x05, "undriven pin follows both pulls");
  CHECK(probe(SA_PIN(3, 2)) == 0x03, "driven-high pin does not follow");
  CHECK(probe(SA_PIN(1, 3)) == 0x00, "driven-low pin does not follow");
  CHECK(probe(SA_PIN(0, 12)) == 0x80, "USB pin is refused, untouched");
  CHECK(forbidden == 0, "a USB / SWD / crystal pin was touched");

  CHECK(set_mode(SA_PIN(2, 6), SA_MODE_HIGH), "proven pin may be driven");
  CHECK(!set_mode(SA_PIN(3, 2), SA_MODE_HIGH), "driven pin may never be driven");
  CHECK(!set_mode(SA_PIN(2, 9), SA_MODE_LOW), "unproven pin may not be driven");
  CHECK(set_mode(SA_PIN(2, 9), SA_MODE_PULL_UP), "weak pull always allowed");
  CHECK(!set_mode(SA_PIN(2, 9), SA_MODE_ANALOG), "analog only on ADC pins");
  CHECK(set_mode(SA_PIN(0, 2), SA_MODE_ANALOG), "analog on PA2");
  CHECK(!set_mode(SA_PIN(0, 13), SA_MODE_PULL_UP), "SWD pin refused");
  // A probe that fails takes the proof away again
  ext[SA_PIN(2, 6)] = 0;
  probe(SA_PIN(2, 6));
  CHECK(!set_mode(SA_PIN(2, 6), SA_MODE_HIGH), "proof is lost on a failed probe");
  ext[SA_PIN(2, 6)] = -1;

  // ADC command: average and spread
  memset(in, 0, sizeof(in));
  in[0] = 0xDB;
  in[1] = 1;
  in[2] = 8;
  in[3] = 9;
  CHECK(cmd(), "adc");
  CHECK((out[1] | out[2] << 8) == 1000 + 9 * 37, "adc value");
  CHECK(contention == 0 && forbidden == 0, "pin safety (info)");
}

static void test_plan_checks(void) {
  reset_chip(&board_ry);
  analog_init();
  sa_scan_t s = ry_scan(true);
  s.reset = SA_NONE;
  send_plan(&s);
  CHECK(scan_op(0, 0, 0) == 8 /* SA_E_COUNTER */, "counter without reset");
  s = ry_scan(true);
  s.addr[1] = SA_PIN(0, 2); // the ADC input as a select pin
  send_plan(&s);
  CHECK(scan_op(0, 0, 0) == 7 /* SA_E_INPUTS */, "input also driven");
  s = ry_scan(true);
  s.addr[1] = SA_PIN(0, 12);
  send_plan(&s);
  CHECK(scan_op(0, 0, 0) == 6 /* SA_E_PINS */, "USB pin in plan");
  s = ry_scan(true);
  s.num_steps = 20;
  s.num_addr = 6;
  s.num_inputs = 2;
  s.addr[3] = SA_PIN(2, 9);
  s.addr[4] = SA_PIN(2, 10);
  s.addr[5] = SA_PIN(2, 11);
  s.input_ch[1] = 3;
  send_plan(&s);
  CHECK(scan_op(0, 0, 0) == 9 /* SA_E_SITES */, "too many sites");
  s = ry_scan(false); // push-pull before any proof
  send_plan(&s);
  CHECK(scan_op(0, 0, 0) == 15 /* SA_E_PROOF */, "push-pull plan needs proof");
  CHECK(contention == 0 && forbidden == 0, "pin safety (plan)");
}

static void test_finder_rongyuan(void) {
  reset_chip(&board_ry);
  ext[SA_PIN(3, 2)] = 1;
  analog_init();
  const sa_scan_t s = ry_scan(true);
  send_plan(&s);
  CHECK(scan_op(0, 0, 0) == 0, "plan ok");
  CHECK((out[2] | out[3] << 8) == R_COLS * R_ROWS, "site count %u",
        out[2] | out[3] << 8);
  CHECK(scan_op(1, 4, 0) == 0, "baseline");
  // Press column 9, row 5 most of the way
  r_press[9][5] = 90;
  r_press[2][1] = 20; // a light touch elsewhere
  CHECK(scan_op(2, 2, 3) == 0, "top");
  const uint16_t site = (uint16_t)(out[3] | out[4] << 8);
  CHECK(out[2] == 3, "three results");
  CHECK(site == SA_SITE(9, 5, 0), "pressed key found at step %u addr %u",
        SA_SITE_STEP(site), SA_SITE_ADDR(site));
  const uint16_t v = (uint16_t)(out[5] | out[6] << 8);
  const uint16_t b = (uint16_t)(out[7] | out[8] << 8);
  CHECK(b > v && b - v > 600, "pressed reads lower here (%u -> %u)", b, v);
  const uint16_t site2 = (uint16_t)(out[9] | out[10] << 8);
  CHECK(site2 == SA_SITE(2, 1, 0), "second change is the light touch");
  // Read values page
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = 3;
  in[2] = 0;
  in[3] = 0;
  CHECK(cmd(), "read values");
  CHECK((out[2] | out[3] << 8) == R_COLS * R_ROWS, "values: count");
  CHECK(contention == 0 && forbidden == 0, "pin safety (finder, weak)");
  // Weak plans never make a pin an output
  int outputs = 0;
  for (int p = 0; p < 80; p++)
    outputs += pin_mode[p] == SA_MODE_LOW || pin_mode[p] == SA_MODE_HIGH;
  CHECK(outputs == 0, "weak plan made %d outputs", outputs);
}

static void test_commit_and_scan(void) {
  reset_chip(&board_ry);
  ext[SA_PIN(3, 2)] = 1;
  analog_init();
  const sa_scan_t s = ry_scan(false);
  sa_block_t blk;
  blank_block(&blk, &s, 100);
  int k = 0;
  for (int c = 0; c < R_COLS && k < 100; c++)
    for (int r = 0; r < R_ROWS && k < 100; r++)
      blk.key_site[k++] = SA_SITE(c, r, 0);
  blk.key_a = 30;
  blk.key_d = 32;
  seal(&blk);

  sa_block_t bad = blk;
  bad.check ^= 1;
  CHECK(commit(&bad) == 13 /* SA_E_CHECK */, "damaged block refused");
  bad = blk;
  bad.key_site[5] = bad.key_site[6];
  seal(&bad);
  CHECK(commit(&bad) == 10 /* SA_E_KEY_SITES */, "two keys on one site");
  bad = blk;
  bad.scan.clock = SA_PIN(3, 2); // a pin the radio drives
  seal(&bad);
  CHECK(commit(&bad) == 15 /* SA_E_PROOF */, "driven control pin refused");
  CHECK(commits == 0, "nothing committed yet");

  CHECK(commit(&blk) == 0, "good block commits (reason %u)", out[1]);
  CHECK(commits == 1, "after-commit ran");
  CHECK(memcmp(page, &blk, sizeof(blk)) == 0, "page holds the block");
  CHECK(sa_block_written() != NULL, "written block readable before reboot");
  CHECK(sa_key(2) == 30 && sa_key(0) == 0, "special keys from the block");

  // "Reboot"
  sa_test_reload();
  CHECK(sa_block_state() == 1, "state good after reboot (%u)", sa_block_state());
  analog_task();
  const uint16_t rest = analog_read(9 * R_ROWS + 5);
  r_press[9][5] = 100;
  analog_task();
  const uint16_t down = analog_read(9 * R_ROWS + 5);
  CHECK(down > rest + 700, "pressed key reads higher after invert (%u -> %u)",
        rest, down);
  CHECK(analog_read(9 * R_ROWS + 4) < rest + 20, "neighbour unchanged");
  CHECK(analog_read(105) == 0, "unused key reads 0");
  // While a block runs, the finder is refused
  memset(in, 0, sizeof(in));
  in[0] = 0xD9;
  in[1] = 1;
  in[2] = SA_PIN(2, 9);
  CHECK(!cmd() && out[1] == 17, "probe refused while active");
  memset(in, 0, sizeof(in));
  in[0] = 0xDA;
  in[1] = 1;
  in[2] = SA_PIN(2, 9);
  in[3] = SA_MODE_PULL_UP;
  CHECK(!cmd(), "set refused while active");
  CHECK(contention == 0 && forbidden == 0, "pin safety (scan)");

  // Power-up proof: if the clock pin is now driven by something, no scan
  ext[SA_PIN(0, 5)] = 0;
  contention = 0;
  sa_test_reload();
  CHECK(sa_block_state() == 3, "proof failure stops the scan");
  CHECK(contention == 0, "no pin driven after a failed proof");
  ext[SA_PIN(0, 5)] = -1;
  sa_test_reload();
  CHECK(sa_block_state() == 1, "back once the pin is free");

  // Erase: scanning stops, finder free again
  memset(in, 0, sizeof(in));
  in[0] = 0xDF;
  in[1] = 3;
  CHECK(cmd() && out[1] == 0, "erase");
  CHECK(sa_block_state() == 0 && analog_read(0) == 0, "erased: nothing scanned");
  CHECK(set_mode(SA_PIN(2, 9), SA_MODE_PULL_UP), "finder free after erase");

  // Damaged page at power-up
  page[100] ^= 0x55;
  sa_test_reload();
  CHECK(sa_block_state() == 0 || sa_block_state() == 2, "damaged page");
  CHECK(sa_block_written() == NULL, "damaged page not used");
}

static void test_madlions_v2(void) {
  reset_chip(&board_v2);
  analog_init();
  sa_scan_t s;
  memset(&s, SA_NONE, sizeof(s));
  s.num_addr = 3;
  s.num_hold = 0;
  s.num_inputs = 9;
  s.num_steps = 1;
  s.flags = SA_FLAG_WEAK;
  s.settle_us = 10;
  s.step_us = 1;
  s.hold_level = 0;
  s.addr[0] = SA_PIN(2, 1);
  s.addr[1] = SA_PIN(2, 2);
  s.addr[2] = SA_PIN(2, 3);
  memcpy(s.input_ch, v2_inputs, 9);
  send_plan(&s);
  CHECK(scan_op(0, 0, 0) == 0, "v2 plan ok");
  CHECK(scan_op(1, 2, 0) == 0, "v2 baseline");
  v2_press[6][4] = 100;
  CHECK(scan_op(2, 1, 1) == 0 && out[2] == 1, "v2 top");
  const uint16_t site = (uint16_t)(out[3] | out[4] << 8);
  CHECK(site == SA_SITE(0, 6, 4), "v2 key found (addr %u input %u)",
        SA_SITE_ADDR(site), SA_SITE_INPUT(site));
  // Commit with push-pull: the select pins prove themselves at commit
  s.flags = 0;
  sa_block_t blk;
  blank_block(&blk, &s, 69);
  int k = 0;
  for (int a = 0; a < 8; a++)
    for (int i = 0; i < 9 && k < 69; i++)
      blk.key_site[k++] = SA_SITE(0, a, i);
  seal(&blk);
  CHECK(commit(&blk) == 0, "v2 commit");
  sa_test_reload();
  CHECK(sa_block_state() == 1, "v2 runs");
  v2_press[6][4] = 0;
  analog_task();
  const uint16_t rest = analog_read(6 * 9 + 4);
  v2_press[6][4] = 100;
  analog_task();
  CHECK(abs((int)analog_read(6 * 9 + 4) - (int)(rest + 700)) <= 3,
        "v2 reads higher when pressed");
  CHECK(contention == 0 && forbidden == 0, "pin safety (v2)");
}

static int check_file(const char *path) {
  FILE *f = fopen(path, "rb");
  if (!f) {
    printf("cannot open %s\n", path);
    return 2;
  }
  sa_block_t b;
  const size_t n = fread(&b, 1, sizeof(b), f);
  fclose(f);
  if (n != sizeof(b)) {
    printf("size %zu, want %zu\n", n, sizeof(b));
    return 1;
  }
  const uint8_t r = sa_block_validate(&b);
  const uint32_t check = sa_fnv1a(&b, offsetof(sa_block_t, check));
  printf("{\"reason\":%u,\"check_ok\":%s,\"size\":%zu}\n", r,
         check == b.check ? "true" : "false", sizeof(b));
  return r == 0 && check == b.check ? 0 : 1;
}

//--------------------------------------------------------------------+
// Behind a maker's updater: start-up decision, image CRC, LEAVE command
//--------------------------------------------------------------------+

extern int leaves;

static void test_rescue(void) {
  soul_rescue_t r;
  memset(&r, 0xA5, sizeof(r)); // whatever RAM held at power-on
  // Power-on: counters start fresh, the start runs
  CHECK(soul_rescue_boot(&r, true, false, 3) == SOUL_RESCUE_RUN, "power-on runs");
  CHECK(r.magic == SOUL_RESCUE_MAGIC && r.failed == 1 && r.boots == 1,
        "power-on counters %u %u", (unsigned)r.failed, (unsigned)r.boots);
  // Two more starts that never get set up over USB still run ...
  CHECK(soul_rescue_boot(&r, false, false, 3) == SOUL_RESCUE_RUN, "2nd start runs");
  CHECK(soul_rescue_boot(&r, false, false, 3) == SOUL_RESCUE_RUN, "3rd start runs");
  // ... the next goes to the maker's updater and counting starts again
  CHECK(soul_rescue_boot(&r, false, false, 3) == SOUL_RESCUE_UPDATER,
        "3 failed starts -> updater");
  CHECK(r.failed == 0, "count cleared after updater");
  // A start the PC set up clears the count
  soul_rescue_boot(&r, false, false, 3);
  soul_rescue_boot(&r, false, false, 3);
  soul_rescue_mounted(&r);
  CHECK(r.failed == 0, "mounted clears");
  CHECK(soul_rescue_boot(&r, false, false, 3) == SOUL_RESCUE_RUN, "runs after a good start");
  // A watchdog reset with our counters -> updater
  CHECK(soul_rescue_boot(&r, false, true, 3) == SOUL_RESCUE_UPDATER, "watchdog -> updater");
  // A watchdog flag without our counters (left by the stock firmware) runs
  memset(&r, 0, sizeof(r));
  CHECK(soul_rescue_boot(&r, false, true, 3) == SOUL_RESCUE_RUN,
        "foreign watchdog flag runs");
  // Power-on always wins over a stale watchdog flag
  CHECK(soul_rescue_boot(&r, true, true, 3) == SOUL_RESCUE_RUN, "power-on + wdt runs");
  // Requests are used once
  r.request = SOUL_REQUEST_ROM;
  CHECK(soul_rescue_boot(&r, false, false, 3) == SOUL_RESCUE_ROM, "ROM request");
  CHECK(soul_rescue_boot(&r, false, false, 3) == SOUL_RESCUE_RUN, "ROM request used once");
  r.request = SOUL_REQUEST_UPDATER;
  CHECK(soul_rescue_boot(&r, false, false, 3) == SOUL_RESCUE_UPDATER, "updater request");
  // A request left over before a power cut is forgotten
  r.request = SOUL_REQUEST_ROM;
  CHECK(soul_rescue_boot(&r, true, false, 3) == SOUL_RESCUE_RUN, "power-on drops requests");
}

static void test_image_crc(void) {
  // Same CRC as build.py soul_crc (reference values computed there)
  const uint32_t one = 0x12345678u;
  CHECK(soul_image_crc_sw(&one, 1, 99, 99) == 0xDF8A8A2Bu, "CRC of one word");
  uint32_t w[64];
  for (uint32_t i = 0; i < 64; i++)
    w[i] = i * 0x9E3779B1u;
  const uint32_t a = soul_image_crc_sw(w, 64, 5, 6);
  CHECK(a == 0x01794567u, "CRC with length/crc words skipped: %08x", (unsigned)a);
  w[5] = 1234;
  w[6] = a; // filling those two in does not change it
  CHECK(soul_image_crc_sw(w, 64, 5, 6) == a, "header words not counted");
  w[40] ^= 1;
  CHECK(soul_image_crc_sw(w, 64, 5, 6) != a, "one bit changed is caught");
}

static void test_leave_cmd(void) {
  leaves = -1;
  memset(in, 0, sizeof(in));
  in[0] = 0xD7;
  in[1] = 3;
  CHECK(!cmd(), "LEAVE mode 3 refused");
  CHECK(leaves == -1, "nothing left on a bad mode");
  for (int m = 0; m <= 2; m++) {
    leaves = -1;
    in[1] = (uint8_t)m;
    CHECK(cmd(), "LEAVE %d", m);
    CHECK(leaves == m, "LEAVE %d reached the board (%d)", m, leaves);
  }
}

int main(int argc, char **argv) {
  if (argc > 1)
    return check_file(argv[1]);
  static const model_t *first = &board_ry;
  model = first;
  test_info_and_pins();
  test_plan_checks();
  test_finder_rongyuan();
  test_commit_and_scan();
  test_madlions_v2();
  test_rescue();
  test_image_crc();
  test_leave_cmd();
  printf("%d checks, %d failed\n", checks, failures);
  return failures ? 1 : 0;
}
