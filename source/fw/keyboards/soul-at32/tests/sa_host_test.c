/*
 * PC test for Soul AT32 (src/soul_at32.c): the scan engine, the key finder
 * commands and the wiring block, run against pretend AT32F405 keyboards; and
 * the universal finder in it (src/soul_finder.c, src/soul_wiring.c: SCAN ops
 * 5..9, BOARD ops 4..5, the SOULWIRE page).
 *
 *   cc -DSA_HOST_TEST -I fw/include fw/src/soul_at32.c fw/src/soul_rescue.c \
 *      fw/src/soul_wiring.c fw/src/soul_finder.c \
 *      fw/keyboards/soul-at32/tests/sa_host_test.c \
 *      fw/keyboards/soul-at32/tests/sa_fake_board.c -o /tmp/sa_host_test
 *   /tmp/sa_host_test            # all checks
 *   /tmp/sa_host_test FILE.bin [WIRE.bin]  # check blocks written by the app
 *                                # (app/at32block.mjs, app/at32wire.mjs)
 *
 * Every pretend board watches for the two things that must never happen:
 * the firmware driving a pin that something else drives, and the firmware
 * touching a USB / SWD / crystal pin.
 */
#include "sa_fake_board.h"
#include "sa_fake_leds.h"
#include "soul_vendor.h"
#include "soul_wiring.h"
#include "usb_poll.h"

#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define SA_E_WIRE_CODE 19
#define SA_E_BUSY_CODE 21

void analog_init(void);
void analog_task(void);
uint16_t analog_read(uint8_t key);
void sa_test_reload(void);
void sa_test_task(void);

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
  for (int p = 0; p < 96; p++)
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
  // Clean Read: the block says 10 us after a select change; playing waits
  // at least 20 (SA_MIN_SETTLE_US), once per address (8 of them here)
  memset(delay_count, 0, sizeof(delay_count));
  analog_task();
  CHECK(delay_count[20] == 8 && delay_count[10] == 0,
        "saved 10 us settle waits 20 while playing (%d x 20, %d x 10)",
        delay_count[20], delay_count[10]);
  CHECK(sa_block_written()->scan.settle_us == 10, "the saved block is unchanged");
  CHECK(contention == 0 && forbidden == 0, "pin safety (v2)");
}

//--------------------------------------------------------------------+
// The universal finder through the commands (SCAN 5..9, BOARD 4..5)
//--------------------------------------------------------------------+

static uint8_t finder_status(void) {
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = 6;
  CHECK(cmd(), "finder status answered");
  return out[1];
}

static int busy_info, busy_status, busy_refused, busy_seen, busy_diag;
static void poll_during_find(void) {
  // A program asking while the finder runs (the firmware's USB poll)
  if (busy_seen++ % 50)
    return;
  uint8_t save_in[64], save_out[64];
  memcpy(save_in, in, 64);
  memcpy(save_out, out, 64);
  memset(in, 0, sizeof(in));
  in[0] = 0xD8;
  busy_info += cmd();
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = 6;
  busy_status += cmd() && out[1] == 2 /* running */ && out[2] != 0;
  memset(in, 0, sizeof(in));
  in[0] = 0xD9; // PROBE: refused while it runs
  in[1] = 1;
  in[2] = SA_PIN(0, 5);
  bool handled;
  memset(out, 0, sizeof(out));
  busy_refused += !sa_command(in, out, &handled) && out[1] == SA_E_BUSY_CODE;
  // SCAN ops 11 (raw ADC) and 12 (notes): not while it runs
  for (uint8_t op = 11; op <= 12; op++) {
    memset(in, 0, sizeof(in));
    in[0] = 0xDE, in[1] = op, in[2] = 2, in[3] = 1, in[4] = 1;
    memset(out, 0, sizeof(out));
    busy_diag += !sa_command(in, out, &handled) && out[1] == SA_E_BUSY_CODE;
  }
  memcpy(in, save_in, 64);
  memcpy(out, save_out, 64);
}

static void wire_read(sw_wiring_t *w, uint8_t op_cmd, uint8_t op) {
  uint8_t *p = (uint8_t *)w;
  for (uint32_t off = 0; off < sizeof(*w); off += 56) {
    memset(in, 0, sizeof(in));
    in[0] = op_cmd;
    in[1] = op;
    in[2] = (uint8_t)off;
    in[3] = (uint8_t)(off >> 8);
    CHECK(cmd(), "read SOULWIRE part");
    memcpy(p + off, &out[4], out[3]);
  }
}

static void wire_stage(const sw_wiring_t *w) {
  const uint8_t *p = (const uint8_t *)w;
  for (uint32_t off = 0; off < sizeof(*w); off += 56) {
    memset(in, 0, sizeof(in));
    in[0] = 0xDE;
    in[1] = 8;
    in[2] = (uint8_t)off;
    in[3] = (uint8_t)(off >> 8);
    in[4] = (uint8_t)(sizeof(*w) - off < 56 ? sizeof(*w) - off : 56);
    memcpy(&in[5], p + off, in[4]);
    CHECK(cmd(), "stage SOULWIRE part");
  }
}

static uint8_t board_op(uint8_t op) {
  memset(in, 0, sizeof(in));
  in[0] = 0xDF;
  in[1] = op;
  cmd();
  return out[1];
}

static void test_universal_rongyuan(void) {
  reset_chip(&board_ry);
  ext[SA_PIN(3, 2)] = 1;
  analog_init();
  // Start, with the pins this board must not have touched (the USB HS pair
  // is wired to nothing here, but the pretend board forbids it)
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = 5;
  in[3 + SA_PIN(1, 14) / 8] |= (uint8_t)(1u << (SA_PIN(1, 14) % 8));
  in[3 + SA_PIN(1, 15) / 8] |= (uint8_t)(1u << (SA_PIN(1, 15) % 8));
  CHECK(cmd() && out[1] == 0, "universal finder starts (%u)", out[1]);
  CHECK(finder_status() == 1, "waiting for the main loop");
  finder_polls = 0;
  finder_poll_hook = poll_during_find;
  analog_task(); // the main loop runs it
  finder_poll_hook = NULL;
  CHECK(finder_polls > 100, "the finder kept USB going (%d polls)",
        finder_polls);
  CHECK(busy_info > 0 && busy_status > 0,
        "INFO and status answered while it runs (%d, %d)", busy_info,
        busy_status);
  CHECK(busy_refused > 0, "pin commands refused while it runs (%d)",
        busy_refused);
  CHECK(busy_diag == 2 * busy_refused, "ops 11 and 12 refused while it runs (%d)",
        busy_diag);
  CHECK(finder_status() == 3 && out[6] == SW_OK && out[13] == 1,
        "finder done: %u reason %u inputs %u (%s)", out[1], out[6], out[13],
        (char *)&out[15]);
  CHECK(out[2] == SW_PH_DONE && out[14] > 10, "progress done, %u floating",
        out[14]);
  // SCAN op 12: the finder's notes, each a known code
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = 12;
  {
    const bool ok = cmd();
    int known = 0;
    for (int i = 0; i < out[1] && i < 10; i++)
      known += out[3 + i * 6] >= SW_NOTE_NOISY && out[3 + i * 6] <= SW_NOTE_RAIL &&
               out[2 + i * 6] < SW_MAX_PINS;
    CHECK(ok && out[1] <= SW_MAX_NOTES && known == out[1], "op 12: %u notes, %d known", out[1], known);
  }

  static sw_wiring_t w;
  wire_read(&w, 0xDE, 7);
  CHECK(w.nstages == 2 && w.stage[0].kind == SW_STAGE_COUNTER &&
            w.stage[0].clock == SA_PIN(0, 5) &&
            w.stage[0].reset == SA_PIN(0, 4) && w.stage[0].states == 16,
        "counter clock PA5 reset PA4, 16 steps");
  CHECK(w.stage[1].kind == SW_STAGE_BINARY && w.stage[1].npins == 3 &&
            w.stage[1].pins[0] == SA_PIN(2, 6) &&
            w.stage[1].pins[2] == SA_PIN(2, 8),
        "select PC6..PC8");
  CHECK(w.src.kind == SW_SRC_ADC && w.src.ninputs == 1 && w.src.ch[0] == 2,
        "one input, ADC channel 2");

  // Walk it with the weak pulls, find a few keys
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = 9;
  in[2] = 1;
  CHECK(cmd() && out[1] == 0 && (out[2] | out[3] << 8) == 128,
        "weak plan: 128 sites (%u)", out[1]);
  CHECK(scan_op(1, 4, 0) == 0, "baseline");
  int found = 0;
  for (int c = 0; c < R_COLS; c += 3)
    for (int r = 0; r < R_ROWS; r += 3) {
      fake_press(SA_SITE(c, r, 0), 100);
      scan_op(2, 2, 3);
      fake_press(SA_SITE(c, r, 0), 0);
      const uint16_t site = (uint16_t)(out[3] | out[4] << 8);
      found += out[2] && site == c * 8 + r && (out[5] | out[6] << 8) <
                                                  (out[7] | out[8] << 8) - 500;
    }
  CHECK(found == 15, "keys found at their SOULWIRE sites (%d of 15)", found);
  // The baseline values at the key sites become key_rest
  w.nkeys = 100;
  int k = 0;
  for (int c = 0; c < R_COLS; c++)
    for (int r = 0; r < R_ROWS && k < 100; r++, k++)
      w.key_site[k] = (uint16_t)(c * 8 + r);
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = 3;
  in[4] = 1;
  CHECK(cmd(), "baseline values");
  for (k = 0; k < 30 && k < w.nkeys; k++)
    w.key_rest[k] = (uint16_t)(out[4 + w.key_site[k] * 2] |
                               out[5 + w.key_site[k] * 2] << 8);
  w.value_mode = SW_VALUE_INVERT;
  w.travel = 700;
  strcpy(w.name, "Universal RY");
  sw_seal(&w);
  wire_stage(&w);
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = 9;
  in[2] = 0;
  CHECK(cmd() && out[1] == 0, "push-pull plan after the pin proof (%u %u)",
        out[1], out[4]);

  sa_scan_t none;
  memset(&none, SA_NONE, sizeof(none));
  none.flags = SA_FLAG_WIRE;
  sa_block_t blk;
  blank_block(&blk, &none, 100);
  for (k = 0; k < 100; k++)
    blk.key_site[k] = w.key_site[k];
  blk.key_a = 30;
  seal(&blk);
  // The old commit does not take it: it goes in with its SOULWIRE block
  CHECK(commit(&blk) == 5, "BOARD op 2 refuses a SOULWIRE block (%u)", out[1]);
  CHECK(commits == 0 && page[0] == 0xFF, "nothing written");
  // A block whose keys differ from the SOULWIRE block's
  sa_block_t bad = blk;
  bad.key_site[3] = 99;
  bad.key_site[99] = 3;
  seal(&bad);
  commit(&bad);
  CHECK(board_op(4) == SA_E_WIRE_CODE, "keys that do not match refused");
  // Something else starts driving a select line: the proof stops it
  commit(&blk);
  ext[SA_PIN(2, 7)] = 0;
  CHECK(board_op(4) == 15, "pin proof at commit");
  ext[SA_PIN(2, 7)] = -1;
  CHECK(board_op(4) == 0 && commits == 1, "committed with its SOULWIRE block");
  CHECK(memcmp(wire_page, &w, sizeof(w)) == 0, "SOULWIRE page written");
  static sw_wiring_t back;
  wire_read(&back, 0xDF, 5);
  CHECK(memcmp(&back, &w, sizeof(w)) == 0, "SOULWIRE page reads back");

  // Power cycle: it scans from the SOULWIRE page
  sa_test_reload();
  CHECK(sa_block_state() == 1, "running from SOULWIRE (state %u)",
        sa_block_state());
  memset(in, 0, sizeof(in));
  in[0] = 0xD8;
  cmd();
  CHECK(out[22] == SW_VERSION && out[23] == 1, "INFO: SOULWIRE scan");
  analog_task();
  const uint16_t rest = analog_read(30);
  fake_press(SA_SITE(3, 6, 0), 100); // key 30 = column 3 row 6
  analog_task();
  CHECK(analog_read(30) > rest + 600 && analog_read(31) < rest + 100,
        "key A reads deeper when pressed (%u -> %u)", rest, analog_read(30));
  fake_press(SA_SITE(3, 6, 0), 0);
  CHECK(analog_read(100) == 0, "unused slots read 0");
  // While it scans, the finder is refused
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = 5;
  CHECK(cmd() && out[1] == 17, "finder refused on a set-up keyboard");
  // A damaged SOULWIRE page: no scan
  wire_page[100] ^= 1;
  sa_test_reload();
  CHECK(sa_block_state() == 2, "damaged SOULWIRE page: state 2");
  wire_page[100] ^= 1;
  sa_test_reload();
  CHECK(sa_block_state() == 1, "and back");
  // Forget: both pages
  CHECK(board_op(3) == 0 && page[0] == 0xFF && wire_page[0] == 0xFF,
        "forget erases both pages");
  CHECK(sa_block_state() == 0, "nothing scanned");
  CHECK(contention == 0, "never drove a driven pin (%d)", contention);
  CHECK(forbidden == 0, "never touched a forbidden pin (%d)", forbidden);
}

// A SOULWIRE block written by app/at32wire.mjs, with the wiring block that
// goes with it
static int check_wire_file(const sa_block_t *b, const char *path) {
  FILE *f = fopen(path, "rb");
  if (!f) {
    printf("cannot open %s\n", path);
    return 2;
  }
  static sw_wiring_t w;
  const size_t n = fread(&w, 1, sizeof(w), f);
  fclose(f);
  model = &board_ry;
  const uint8_t r = n == sizeof(w) ? sw_validate(&w) : SW_E_MAGIC;
  bool match = w.nkeys == b->num_keys;
  for (uint32_t k = 0; match && k < b->num_keys; k++)
    match = w.key_site[k] == b->key_site[k];
  printf("{\"wire_reason\":%u,\"wire_size\":%zu,\"match\":%s}\n", r,
         sizeof(w), match ? "true" : "false");
  return r == SW_OK && match ? 0 : 1;
}

static int check_file(const char *path, const char *wire) {
  FILE *f = fopen(path, "rb");
  if (!f) {
    printf("cannot open %s\n", path);
    return 2;
  }
  sa_block_t b;
  const size_t n = fread(&b, 1, sizeof(b), f);
  fclose(f);
  if (n >= 4 && memcmp(&b, SL_MAGIC, 4) == 0) {
    // A light block (include/soul_light.h), with a chip part or without
    static sl_page_t l;
    f = fopen(path, "rb");
    const size_t got = f ? fread(&l, 1, sizeof(l), f) : 0;
    const bool more = f && fgetc(f) != EOF;
    if (f)
      fclose(f);
    const size_t want = l.b.order == SL_ORDER_CHIP ? sizeof(l) : sizeof(l.b);
    const uint8_t r = got == want && !more ? sl_page_validate(&l) : 255;
    printf("{\"light\":true,\"reason\":%u,\"size\":%zu,\"want\":%zu}\n", r, got,
           want);
    return r == 0 ? 0 : 1;
  }
  if (n != sizeof(b)) {
    printf("size %zu, want %zu\n", n, sizeof(b));
    return 1;
  }
  const uint8_t r = sa_block_validate(&b);
  const uint32_t check = sa_fnv1a(&b, offsetof(sa_block_t, check));
  printf("{\"reason\":%u,\"check_ok\":%s,\"size\":%zu}\n", r,
         check == b.check ? "true" : "false", sizeof(b));
  if (wire)
    return check_wire_file(&b, wire) | (r == 0 && check == b.check ? 0 : 1);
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

// Soul-AT32-RY picks its USB port at run time (board.c): a start on one
// port, 2 s without bus activity, a reset onto the other (soul_usb_next).
// Plays a board out start by start; returns the starts until the maker's
// updater (0: none within `limit`). mount_on: the port that mounts (-1:
// none). host: a PC's pull-downs seen.
static int usb_play(int first, int mount_on, bool host, int limit,
                    uint32_t *failed_max) {
  soul_rescue_t r;
  memset(&r, 0, sizeof(r));
  bool power_on = true;
  *failed_max = 0;
  for (int n = 1; n <= limit; n++) {
    uint32_t taken = 0xDEAD;
    const soul_rescue_action_t a =
        soul_rescue_boot_usb(&r, power_on, false, 3, &taken);
    power_on = false;
    if (a == SOUL_RESCUE_UPDATER)
      return n;
    if (a != SOUL_RESCUE_RUN || r.request != SOUL_REQUEST_NONE)
      return -1;
    if (r.failed > *failed_max)
      *failed_max = r.failed;
    const int port = taken ? (int)(taken & SOUL_USB_PORT) : first;
    if (port == mount_on) {
      soul_rescue_mounted(&r);
      return 0;
    }
    r.request = soul_usb_next(taken, (uint32_t)port, host);
  }
  return 0;
}

static void test_usb_retry(void) {
  soul_rescue_t r;
  uint32_t taken, fmax;
  // Plain starts take no USB request
  memset(&r, 0, sizeof(r));
  CHECK(soul_rescue_boot_usb(&r, true, false, 3, &taken) == SOUL_RESCUE_RUN &&
            taken == 0, "power-on takes no USB request");
  // First port silent -> the other port, free
  const uint32_t q = soul_usb_next(0, 0, true);
  CHECK((q & 0xFFFFFF00u) == SOUL_REQUEST_USB && (q & SOUL_USB_PORT) == 1 &&
            (q & SOUL_USB_FREE) && (q & SOUL_USB_SECOND),
        "port 0 silent -> port 1, free (%08x)", (unsigned)q);
  CHECK((soul_usb_next(0, 1, false) & SOUL_USB_PORT) == 0, "port 1 silent -> port 0");
  // The free start: no strike, not held against the limit, port handed on
  r.failed = 3;
  r.request = q;
  CHECK(soul_rescue_boot_usb(&r, false, false, 3, &taken) == SOUL_RESCUE_RUN &&
            taken == q && r.failed == 3 && r.request == 0,
        "free USB start at the limit runs, no strike (%u)", (unsigned)r.failed);
  // ... but the watchdog and an updater request still win
  r.request = q;
  CHECK(soul_rescue_boot_usb(&r, false, true, 3, &taken) == SOUL_RESCUE_UPDATER,
        "watchdog during a swap -> updater");
  // A non-free USB start counts like any start
  r.failed = 1;
  r.request = SOUL_REQUEST_USB | 1;
  CHECK(soul_rescue_boot_usb(&r, false, false, 3, &taken) == SOUL_RESCUE_RUN &&
            r.failed == 2 && taken == (SOUL_REQUEST_USB | 1),
        "counted USB start counts");
  // A USB word after a power cut is forgotten
  r.request = q;
  CHECK(soul_rescue_boot_usb(&r, true, false, 3, &taken) == SOUL_RESCUE_RUN &&
            taken == 0, "power-on drops the USB try");

  // Boards played out
  CHECK(usb_play(0, 0, true, 200, &fmax) == 0 && fmax == 1, "FS board, FS first: mounts");
  CHECK(usb_play(0, 1, true, 200, &fmax) == 0 && fmax == 1,
        "HS board, FS first: swap, mounts, no extra strike (%u)", (unsigned)fmax);
  CHECK(usb_play(1, 0, true, 200, &fmax) == 0 && fmax == 1, "FS board, HS first: mounts");
  int n = usb_play(0, -1, true, 1000, &fmax);
  CHECK(n == 2 * 3 * (int)SOUL_USB_ROUNDS + 1 && fmax == 3,
        "dead USB, PC there: updater after %d starts (max strikes %u)", n,
        (unsigned)fmax);
  n = usb_play(0, -1, false, 1000, &fmax);
  CHECK(n == 0 && fmax == 1, "no PC there: never the updater, no strikes (%d, %u)",
        n, (unsigned)fmax);
  // A PC seen in the first half of a round only still counts the round
  uint32_t t = soul_usb_next(0, 0, true);
  t = soul_usb_next(t, 1, false);
  CHECK(((t & 0xFFu) >> SOUL_USB_ROUNDS_SHIFT) == 1 && (t & SOUL_USB_FREE),
        "round with a PC seen once counted (%08x)", (unsigned)t);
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

// SCAN op 10: drive up to 4 pins, read channels while they are driven
static void drive_sample(uint8_t flag, const uint8_t *pins, uint8_t np,
                         uint8_t levels, uint8_t repeat, const uint8_t *ch,
                         uint8_t nch) {
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = 10;
  in[2] = flag;
  in[3] = 30;
  in[4] = 4;
  in[5] = np;
  memcpy(&in[6], pins, np < 4 ? np : 4);
  in[10] = levels;
  in[11] = repeat;
  in[12] = nch;
  memcpy(&in[13], ch, nch < 15 ? nch : 15);
  CHECK(cmd(), "op 10 answered");
}

static void test_drive_sample(void) {
  reset_chip(&board_ry);
  analog_init();
  memset(in, 0, sizeof(in));
  in[0] = 0xD8;
  CHECK(cmd() && out[26] == 1, "info: op 10 is there");
  const uint8_t c6 = SA_PIN(2, 6), c7 = SA_PIN(2, 7), c8 = SA_PIN(2, 8);
  const uint8_t ch2[1] = {2};
  // Refusals: nothing driven
  const uint8_t sel[2] = {c6, c7};
  drive_sample(0, sel, 2, 3, 1, ch2, 1);
  CHECK(out[1] == 1 && drive_samples == 0, "op 10 without the owner's leave refused");
  const uint8_t five[5] = {c6, c7, c8, SA_PIN(2, 9), SA_PIN(2, 10)};
  memset(in, 0, sizeof(in));
  in[0] = 0xDE, in[1] = 10, in[2] = 1, in[3] = 30, in[4] = 4, in[5] = 5;
  memcpy(&in[6], five, 4);
  in[11] = 1;
  CHECK(cmd() && out[1] == 1 && drive_samples == 0, "op 10: more than 4 pins refused");
  const uint8_t pa2[1] = {SA_PIN(0, 2)};
  drive_sample(1, pa2, 1, 1, 1, ch2, 1);
  CHECK(out[1] == 1 && drive_samples == 0, "op 10: a pin whose own channel is read refused");
  const uint8_t dup[2] = {c6, c6};
  drive_sample(1, dup, 2, 1, 1, ch2, 1);
  CHECK(out[1] == 1 && drive_samples == 0, "op 10: the same pin twice refused");
  const uint8_t usb[1] = {SA_PIN(0, 12)};
  drive_sample(1, usb, 1, 1, 1, ch2, 1);
  CHECK(out[1] == 1 && drive_samples == 0 && forbidden == 0, "op 10: a USB pin refused, untouched");
  drive_sample(1, sel, 2, 3, 0, ch2, 1);
  CHECK(out[1] == 1 && drive_samples == 0, "op 10: repeat 0 refused");
  in[3] = 101;
  CHECK(cmd() && out[1] == 1 && drive_samples == 0, "op 10: settle over 100 us refused");

  // Normal: PC6 + PC7 high select row 3 while ch2 is read
  drive_sample(1, sel, 2, 3, 1, ch2, 1);
  const int rest3 = 2200 + ((3 * 13) % 40) * 3 - 60;
  int v = out[3] | out[4] << 8;
  CHECK(out[1] == 0 && out[2] == 3 && v >= rest3 && v <= rest3 + 2,
        "op 10: row 3 read while PC6 PC7 driven (status %u, %d, want %d)", out[1], v, rest3);
  CHECK(pin_mode[c6] == SA_MODE_FLOAT && pin_mode[c7] == SA_MODE_FLOAT, "op 10: pins float after");
  CHECK(pin_mode[SA_PIN(0, 2)] == SA_MODE_ANALOG, "op 10: the input pin in analog mode");
  r_press[0][3] = 100;
  drive_sample(1, sel, 2, 3, 1, ch2, 1);
  v = out[3] | out[4] << 8;
  CHECK(out[1] == 0 && v < rest3 - 700, "op 10: a pressed key shows (%d)", v);
  r_press[0][3] = 0;
  // Pulses: the counter clock PA5 driven high 3 times, then read
  const uint8_t clk[1] = {SA_PIN(0, 5)};
  const int before = drive_samples;
  drive_sample(1, clk, 1, 1, 3, ch2, 1);
  v = out[3] | out[4] << 8;
  const int rest_c3 = 2200 + ((3 * 7) % 40) * 3 - 60;
  CHECK(out[1] == 0 && drive_samples - before == 3 && v >= rest_c3 && v <= rest_c3 + 2,
        "op 10: repeat 3 clocks the counter to column 3 (%d, want %d)", v, rest_c3);
  CHECK(contention == 0 && brief_fights == 0, "op 10: no fights so far");

  // A pin another chip holds: does not follow, everything floats, nothing read
  ext[SA_PIN(3, 2)] = 1;
  const uint8_t held[2] = {c8, SA_PIN(3, 2)};
  drive_sample(1, held, 2, 0, 1, ch2, 1);
  CHECK(out[1] == 2 && out[2] == 1 && brief_fights == 1, "op 10: PD2 held high by another chip does not follow (status %u mask %u)", out[1], out[2]);
  CHECK(pin_mode[c8] == SA_MODE_FLOAT && pin_mode[SA_PIN(3, 2)] == SA_MODE_FLOAT, "op 10: all float after a pin did not follow");
  // An ADC pin another chip drives up and down: refused before driving
  noisy_ch = 4;
  const uint8_t busy[2] = {c6, SA_PIN(0, 4)};
  const int ds = drive_samples;
  drive_sample(1, busy, 2, 3, 1, ch2, 1);
  CHECK(out[1] == 3 && out[2] == 1 && drive_samples == ds, "op 10: busy ADC pin PA4 refused (status %u index %u)", out[1], out[2]);
  CHECK(pin_mode[SA_PIN(0, 4)] == SA_MODE_FLOAT, "op 10: the busy pin floats again");
  // Status 3 says what it saw: lowest, highest and the 8 readings
  {
    const uint16_t lo = (uint16_t)(out[3] | out[4] << 8), hi = (uint16_t)(out[5] | out[6] << 8);
    int ok = 0, lows = 0;
    uint16_t mn = 0xFFFF, mx = 0;
    for (int i = 0; i < 8; i++) {
      const uint16_t r = (uint16_t)(out[7 + i * 2] | out[8 + i * 2] << 8);
      ok += r == 100 || r == 3000;
      lows += r == 100;
      mn = r < mn ? r : mn;
      mx = r > mx ? r : mx;
    }
    CHECK(lo == 100 && hi == 3000 && mn == lo && mx == hi && ok == 8 && lows == 4,
          "op 10 status 3: lo %u hi %u and the 8 readings (%d fit, %d low)", lo, hi, ok, lows);
  }
  noisy_ch = -1;
  CHECK(contention == 0 && forbidden == 0, "pin safety (op 10)");
}

// SCAN op 11 (raw ADC readings in a chosen pin mode) and INFO byte 27
static void raw_adc(uint8_t ch, uint8_t mode, uint8_t n, uint8_t wait) {
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = 11;
  in[2] = ch;
  in[3] = mode;
  in[4] = n;
  in[5] = wait;
  CHECK(cmd(), "op 11 answered");
}

static int raw_all(int n, uint16_t lo, uint16_t hi) {
  int k = 0;
  for (int i = 0; i < n; i++) {
    const uint16_t v = (uint16_t)(out[3 + i * 2] | out[4 + i * 2] << 8);
    k += v >= lo && v <= hi;
  }
  return k;
}

static void test_raw_adc(void) {
  reset_chip(&board_ry);
  analog_init();
  memset(in, 0, sizeof(in));
  in[0] = 0xD8;
  CHECK(cmd() && out[27] == 1, "info: ops 11 and 12 are there");
  const uint8_t pb1 = SA_PIN(1, 1); // ch9, nothing drives it
  raw_adc(9, 3, 28, 30);
  CHECK(out[1] == 0 && out[2] == 28 && raw_all(28, 4095, 4095) == 28,
        "op 11: PB1 with the pull-up reads the top (%u %u)", out[1], out[2]);
  CHECK(pin_mode[pb1] == SA_MODE_FLOAT, "op 11: the pin floats after");
  raw_adc(9, 4, 5, 0);
  CHECK(out[1] == 0 && out[2] == 5 && raw_all(5, 0, 0) == 5, "op 11: with the pull-down, ground");
  raw_adc(9, 1, 3, 0);
  CHECK(out[1] == 0 && raw_all(3, 1333, 1333) == 3, "op 11: analog, the charge left on it");
  CHECK(pin_mode[pb1] == SA_MODE_FLOAT, "op 11: floats after analog too");
  // Mode 0: as it is, and left that way
  memset(in, 0, sizeof(in));
  in[0] = 0xDA, in[1] = 1, in[2] = pb1, in[3] = SA_MODE_PULL_UP;
  CHECK(cmd(), "PB1 pulled up");
  raw_adc(9, 0, 2, 0);
  CHECK(out[1] == 0 && raw_all(2, 4095, 4095) == 2 && pin_mode[pb1] == SA_MODE_PULL_UP,
        "op 11 mode 0: read as it is, left pulled up");
  // The sensor input: rest readings, wait counted
  const uint32_t t = now_us;
  raw_adc(2, 1, 4, 200);
  CHECK(out[1] == 0 && raw_all(4, 2100, 2300) == 4 && now_us - t >= 200,
        "op 11: the sensor's rest readings after 200 us");
  // Refusals: nothing touched
  pin_mode[pb1] = SA_MODE_PULL_DOWN;
  const struct { uint8_t ch, mode, n, wait; } bad[] = {
      {16, 1, 1, 0}, {9, 5, 1, 0}, {9, 1, 0, 0}, {9, 1, 29, 0}, {9, 1, 1, 201}};
  int refused = 0;
  for (size_t i = 0; i < sizeof(bad) / sizeof(bad[0]); i++) {
    raw_adc(bad[i].ch, bad[i].mode, bad[i].n, bad[i].wait);
    refused += out[1] == 1 && out[2] == 0;
  }
  CHECK(refused == 5 && pin_mode[pb1] == SA_MODE_PULL_DOWN, "op 11: bad requests refused (%d)", refused);
  CHECK(contention == 0 && forbidden == 0 && drive_tests == 0 && drive_samples == 0,
        "op 11 never drives a pin");
}

//--------------------------------------------------------------------+
// Lighting: SCAN ops 13..19, the light block, the LED driver
//--------------------------------------------------------------------+

#define PA10 SA_PIN(0, 10)

static bool light(uint8_t op, const uint8_t *args, uint8_t nargs) {
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = (uint8_t)(SL_SCAN_OP + op);
  memcpy(&in[2], args, nargs);
  return cmd();
}

static uint8_t light_test(uint8_t data, uint8_t power, uint8_t mode,
                          uint8_t count, uint8_t first, uint8_t n, uint8_t r,
                          uint8_t g, uint8_t b, uint8_t order) {
  const uint8_t a[10] = {data, power, mode, count, first, n, r, g, b, order};
  CHECK(light(1, a, sizeof(a)), "light test answered");
  return out[1];
}

static uint8_t light_off(void) {
  CHECK(light(2, NULL, 0), "light off answered");
  return out[1];
}

static void light_info(void) { CHECK(light(0, NULL, 0), "light info answered"); }

static uint8_t light_commit(const sl_block_t *b) {
  const uint8_t *p = (const uint8_t *)b;
  for (uint32_t off = 0; off < sizeof(*b); off += 56) {
    uint8_t a[59];
    a[0] = (uint8_t)off;
    a[1] = (uint8_t)(off >> 8);
    a[2] = (uint8_t)(sizeof(*b) - off < 56 ? sizeof(*b) - off : 56);
    memcpy(&a[3], p + off, a[2]);
    CHECK(light(3, a, (uint8_t)(3 + a[2])), "light stage chunk");
  }
  CHECK(light(4, NULL, 0), "light commit answered");
  return out[1];
}

static uint8_t light_forget(void) {
  CHECK(light(6, NULL, 0), "light forget answered");
  return out[1];
}

static void light_seal(sl_block_t *b) {
  b->check = sa_fnv1a(b, offsetof(sl_block_t, check));
}

static sl_block_t light_block(uint8_t count) {
  sl_block_t b;
  memset(&b, 0, sizeof(b));
  memcpy(b.magic, SL_MAGIC, 4);
  b.version = SL_VERSION;
  b.data_pin = PA10;
  b.power_pin = SA_NONE;
  b.power_mode = 0;
  b.order = SL_ORDER_GRB;
  b.count = count;
  b.max_brightness = 128;
  memset(b.key_led, SA_NONE, sizeof(b.key_led));
  for (uint8_t k = 0; k < count && k < SA_MAX_KEYS; k++)
    b.key_led[k] = (uint8_t)(count - 1 - k);
  for (uint8_t i = 0; i < count; i++) {
    b.point[i][0] = (uint8_t)(i % 15 * 16);
    b.point[i][1] = (uint8_t)(i / 15 * 16 > 64 ? 64 : i / 15 * 16);
  }
  b.flags[0] = 1;
  light_seal(&b);
  return b;
}

static bool led_is(int i, uint8_t r, uint8_t g, uint8_t b) {
  return led_rgb[i][0] == r && led_rgb[i][1] == g && led_rgb[i][2] == b;
}

static bool leds_dark(int from, int to) {
  for (int i = from; i < to; i++)
    if (!led_is(i, 0, 0, 0))
      return false;
  return true;
}

// ms milliseconds of the main loop: the LED driver every millisecond
static void loop_ms(uint32_t ms) {
  for (uint32_t i = 0; i < ms; i++) {
    now_us += 1000;
    rgb_driver_flush();
  }
}

// A new pretend chip whose LED supply has no switch (always on)
static void reset_lit(const model_t *m) {
  reset_chip(m);
  leds_rail(LED_RAIL_ALWAYS, 0);
}

static bool pa10_usable_in_info(void) {
  memset(in, 0, sizeof(in));
  in[0] = 0xD8;
  cmd();
  return (out[9 + PA10 / 8] >> (PA10 % 8)) & 1;
}

static void test_light(void) {
  reset_lit(&board_ry);
  analog_init();
  sl_init();

  // INFO says the light command is there (with probe, settle, bit-bang);
  // nothing saved yet
  memset(in, 0, sizeof(in));
  in[0] = 0xD8;
  CHECK(cmd() && out[28] == 3, "INFO[28] = 3 with lighting and a chip (%u)", out[28]);
  light_info();
  CHECK(out[1] == 1 && out[2] == SL_MAX_LEDS && out[3] == 0 &&
            out[10] == SL_ST_NONE && (out[12] | out[13] << 8) == sizeof(sl_page_t) && out[14] == 255,
        "light info, nothing saved (%u %u %u %u)", out[1], out[2], out[3], out[10]);
  CHECK(sizeof(sl_block_t) == 509 && sizeof(sl_page_t) == 909,
        "light block is 509 bytes, 909 with a chip part");
  CHECK(led_frames == 0 && pin_mode[PA10] == SA_MODE_FLOAT,
        "no light block: nothing sent, PA10 untouched");

  // Test refusals: nothing driven, nothing sent
  CHECK(light_test(PA10, SA_NONE, 0, 0, 0, 1, 9, 9, 9, 0) == 1, "count 0 refused");
  CHECK(light_test(PA10, SA_NONE, 0, 129, 0, 1, 9, 9, 9, 0) == 1, "count 129 refused");
  CHECK(light_test(PA10, SA_NONE, 0, 8, 0, 1, 9, 9, 9, 2) == 1, "order 2 refused");
  CHECK(light_test(SA_PIN(0, 9), SA_NONE, 0, 8, 0, 1, 9, 9, 9, 0) == 1,
        "data pin other than PA10 refused");
  CHECK(light_test(SA_PIN(0, 13), SA_NONE, 0, 8, 0, 1, 9, 9, 9, 0) == 1,
        "SWD as data pin refused");
  CHECK(light_test(PA10, PA10, SA_MODE_PULL_UP, 8, 0, 1, 9, 9, 9, 0) == 1,
        "power pin = data pin refused");
  CHECK(light_test(PA10, SA_PIN(1, 5), SA_MODE_ANALOG, 8, 0, 1, 9, 9, 9, 0) == 1,
        "power mode 3 refused");
  CHECK(light_test(PA10, SA_PIN(1, 5), 0, 8, 0, 1, 9, 9, 9, 0) == 1,
        "power mode 0 refused");
  CHECK(light_test(PA10, SA_PIN(0, 11), SA_MODE_PULL_UP, 8, 0, 1, 9, 9, 9, 0) == 1,
        "USB pin as power pin refused");
  CHECK(light_test(PA10, SA_PIN(0, 14), SA_MODE_PULL_UP, 8, 0, 1, 9, 9, 9, 0) == 1,
        "SWD pin as power pin refused");
  CHECK(led_frames == 0 && drive_tests == 0 && pin_mode[PA10] == SA_MODE_FLOAT,
        "refused tests drive nothing");

  // A test frame: LEDs 2..4 lit, each channel capped at 64, GRB on the wire
  CHECK(light_test(PA10, SA_NONE, 0, 10, 2, 3, 200, 10, 0, SL_ORDER_GRB) == 0,
        "test frame (status %u)", out[1]);
  CHECK(led_frames == 1 && led_n == 10 && led_faults == 0,
        "one frame of 10 LEDs (%d frames, %d LEDs, %d faults)", led_frames, led_n,
        led_faults);
  CHECK(leds_dark(0, 2) && led_is(2, 64, 10, 0) && led_is(4, 64, 10, 0) &&
            leds_dark(5, 10),
        "LEDs 2..4 at (64, 10, 0), the rest dark");
  CHECK(led_wire[3][0] == 10 && led_wire[3][1] == 64 && led_wire[3][2] == 0,
        "GRB: green first on the wire");
  CHECK(pin_mode[PA10] == SA_MODE_LOW && leds_pin() == PA10, "PA10 is the LED output");
  CHECK(drive_tests >= 2, "PA10 drive-checked both ways before it was driven");
  light_info();
  CHECK(out[10] == SL_ST_TEST, "state: test (%u)", out[10]);
  CHECK(!pa10_usable_in_info() && probe(PA10) == 0x80,
        "the lights hold PA10: the key finder can't touch it");
  // RGB order: red first on the wire (a GRB chain then shows it swapped)
  CHECK(light_test(PA10, SA_NONE, 0, 4, 0, 1, 50, 20, 5, SL_ORDER_RGB) == 0,
        "RGB test frame");
  CHECK(led_n == 4 && led_wire[0][0] == 50 && led_wire[0][1] == 20 &&
            led_wire[0][2] == 5 && leds_dark(1, 4),
        "RGB: red first on the wire");
  // Many LEDs at full white: capped at 64 a channel and the whole budget
  CHECK(light_test(PA10, SA_NONE, 0, 128, 0, 128, 255, 255, 255, 0) == 0,
        "white test on 128 LEDs");
  uint32_t sum = 0;
  bool capped = true;
  for (int i = 0; i < led_n; i++)
    for (int j = 0; j < 3; j++) {
      sum += led_rgb[i][j];
      capped &= led_rgb[i][j] <= SL_TEST_MAX;
    }
  CHECK(led_n == 128 && capped && sum <= SL_TEST_BUDGET && sum > SL_TEST_BUDGET / 2,
        "test current budget held (%u)", (unsigned)sum);
  CHECK(light_test(PA10, SA_NONE, 0, 8, 6, 9, 30, 30, 30, 0) == 0 &&
            leds_dark(0, 6) && led_is(6, 30, 30, 30) && led_is(7, 30, 30, 30),
        "lit range clipped at the count");

  // Off: dark frame, PA10 let go (weak pull-down), nothing held
  int frames = led_frames;
  CHECK(light_off() == 0, "off");
  CHECK(led_frames == frames + 1 && led_n == 8 && leds_dark(0, 8),
        "off sends every LED dark");
  CHECK(pin_mode[PA10] == SA_MODE_PULL_DOWN && leds_pin() == SA_NONE,
        "PA10 let go, held low by its pull-down");
  light_info();
  CHECK(out[10] == SL_ST_NONE && pa10_usable_in_info(), "after off: no lights, PA10 free");

  // Power pin: weak pull-up, then push-pull high (drive-checked)
  CHECK(light_test(PA10, SA_PIN(1, 5), SA_MODE_PULL_UP, 4, 0, 4, 1, 2, 3, 0) == 0 &&
            pin_mode[SA_PIN(1, 5)] == SA_MODE_PULL_UP,
        "power pin on its weak pull-up");
  int tests = drive_tests;
  CHECK(light_test(PA10, SA_PIN(1, 5), SA_MODE_HIGH, 4, 0, 4, 1, 2, 3, 0) == 0 &&
            pin_mode[SA_PIN(1, 5)] == SA_MODE_HIGH && drive_tests >= tests + 4,
        "push-pull power after its drive check");
  CHECK(light_off() == 0 && pin_mode[SA_PIN(1, 5)] == SA_MODE_FLOAT,
        "off lets the power pin float");
  // A power pin another chip drives: push-pull refused (3), weak fine
  ext[SA_PIN(1, 6)] = 1;
  frames = led_frames;
  CHECK(light_test(PA10, SA_PIN(1, 6), SA_MODE_HIGH, 4, 0, 4, 1, 2, 3, 0) == 3,
        "held power pin: push-pull refused (%u)", out[1]);
  CHECK(led_frames == frames && pin_mode[SA_PIN(1, 6)] == SA_MODE_FLOAT &&
            pin_mode[PA10] != SA_MODE_LOW,
        "nothing held after the refusal");
  CHECK(light_test(PA10, SA_PIN(1, 6), SA_MODE_PULL_DOWN, 4, 0, 4, 1, 2, 3, 0) == 0,
        "held power pin with a weak pull is fine");
  light_off();
  ext[SA_PIN(1, 6)] = -1;
  // The data pin held by another chip: status 2, never driven
  ext[PA10] = 0;
  frames = led_frames;
  const int fights = brief_fights;
  CHECK(light_test(PA10, SA_NONE, 0, 4, 0, 4, 1, 2, 3, 0) == 2,
        "data pin another chip holds: status 2 (%u)", out[1]);
  CHECK(led_frames == frames && brief_fights > fights && pin_mode[PA10] != SA_MODE_LOW,
        "it only met the microsecond drive check");
  ext[PA10] = -1;
  CHECK(contention == 0 && forbidden == 0 && led_faults == 0, "pin safety (light test)");

  // Light block checks (op 17 reasons); the page stays blank
  const sl_block_t good = light_block(68);
  sl_block_t bad = good;
  memcpy(bad.magic, "SLIX", 4);
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_MAGIC, "bad magic (%u)", out[1]);
  bad = good;
  bad.version = 2;
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_MAGIC, "bad version");
  bad = good;
  bad.count = 0;
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_FIELDS, "count 0");
  bad = good;
  bad.count = 129;
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_FIELDS, "count 129");
  bad = good;
  bad.order = 5;
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_FIELDS, "order 5");
  bad.order = SL_ORDER_CHIP;
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_CHIP, "order 4 with no chip part");
  bad = good;
  bad.power_pin = SA_PIN(1, 5);
  bad.power_mode = SA_MODE_ANALOG;
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_FIELDS, "power mode 3");
  bad = good;
  bad.key_led[3] = 68;
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_KEYS, "key LED past the count");
  bad = good;
  bad.point[67][0] = 225;
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_POINTS, "x 225");
  bad = good;
  bad.point[5][1] = 65;
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_POINTS, "y 65");
  bad = good;
  bad.point[100][1] = 200; // past the count: not looked at
  light_seal(&bad);
  bad.check ^= 1;
  CHECK(light_commit(&bad) == SL_E_CHECK, "check word");
  bad = good;
  bad.data_pin = SA_PIN(0, 9);
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_DATA_PIN, "data pin PA9");
  bad = good;
  bad.power_pin = PA10;
  bad.power_mode = SA_MODE_PULL_UP;
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_POWER_PIN, "power pin = data pin");
  bad = good;
  bad.power_pin = SA_PIN(0, 13);
  bad.power_mode = SA_MODE_PULL_UP;
  light_seal(&bad);
  CHECK(light_commit(&bad) == SL_E_POWER_PIN, "power pin SWD");
  ext[PA10] = 1;
  CHECK(light_commit(&good) == SL_E_DATA_DRIVE, "data pin held: drive check (%u)",
        out[1]);
  ext[PA10] = -1;
  bad = good;
  bad.power_pin = SA_PIN(1, 6);
  bad.power_mode = SA_MODE_LOW;
  light_seal(&bad);
  ext[SA_PIN(1, 6)] = 1;
  CHECK(light_commit(&bad) == SL_E_POWER_DRIVE, "push-pull power held (%u)", out[1]);
  ext[SA_PIN(1, 6)] = -1;
  bool blank = true;
  for (uint32_t i = 0; i < sizeof(sl_block_t); i++)
    blank &= light_page[i] == 0xFF;
  CHECK(blank && sl_block_written() == NULL, "nothing written by a refused commit");
  // Short stage writes refused
  {
    const uint8_t a[3] = {0x80, 0x03, 14}; // offset 896 + 14 > 909
    CHECK(!light(3, a, 3), "stage past the block refused");
    const uint8_t b2[3] = {0, 0, 57};
    CHECK(!light(3, b2, 3), "stage longer than 56 refused");
  }

  // A good block: written, read back, lit
  frames = led_frames;
  CHECK(light_commit(&good) == SL_OK, "good light block commits (%u)", out[1]);
  CHECK(memcmp(light_page, &good, sizeof(good)) == 0, "light page holds the block");
  CHECK(led_frames == frames, "no frame before the supply settled");
  loop_ms(SL_SETTLE_MS);
  CHECK(led_frames == frames + 1 && led_n == 68 && leds_dark(0, 68), "lit: 68 LEDs, all dark");
  light_info();
  CHECK(out[3] == 1 && out[4] == PA10 && out[5] == SA_NONE && out[7] == 68 &&
            out[8] == 0 && out[9] == 128 && out[10] == SL_ST_LIT && out[11] == 0,
        "light info after commit (%u %u %u %u %u %u)", out[3], out[4], out[7], out[9],
        out[10], out[11]);
  {
    uint8_t back[sizeof(sl_page_t)];
    bool okread = true;
    for (uint32_t off = 0; off < sizeof(back); off += 56) {
      const uint8_t a[2] = {(uint8_t)off, (uint8_t)(off >> 8)};
      okread &= light(5, a, 2) && (out[1] | out[2] << 8) == sizeof(back);
      memcpy(back + off, &out[4], out[3]);
    }
    CHECK(okread && memcmp(back, &good, sizeof(good)) == 0 &&
              back[sizeof(good)] == 0xFF && back[sizeof(back) - 1] == 0xFF,
          "op 18 reads the block back");
  }
  CHECK(sl_rt_count == 68 && sl_rt_max == 128 && sl_rt_key_led[0] == 67 &&
            sl_rt_point[16][0] == 16 && sl_rt_point[16][1] == 16 && sl_rt_flag[0] == 1,
        "runtime layout from the block");
  CHECK(sl_rt_matrix[0][0] == 0 && sl_rt_matrix[5][0] == 60,
        "matrix from the LED places (%u %u)", sl_rt_matrix[0][0], sl_rt_matrix[5][0]);

  // The normal lighting: max_brightness caps every channel; only changes go out
  frames = led_frames;
  rgb_driver_set(0, 255, 100, 0);
  rgb_driver_set(67, 10, 20, 30);
  rgb_driver_set(68, 255, 255, 255); // past the count: never sent
  rgb_driver_flush();
  CHECK(led_frames == frames + 1 && led_n == 68 && led_is(0, 128, 100, 0) &&
            led_is(67, 10, 20, 30) && leds_dark(1, 67),
        "effect colours on the wire, capped at 128");
  rgb_driver_set(0, 255, 100, 0);
  rgb_driver_flush();
  CHECK(led_frames == frames + 1, "nothing changed: nothing sent");

  // A test pauses the normal lighting; off brings it back as it was
  CHECK(light_test(PA10, SA_NONE, 0, 68, 10, 1, 0, 0, 40, 0) == 0, "test over the lights");
  frames = led_frames;
  rgb_driver_set(1, 50, 50, 50);
  rgb_driver_flush();
  CHECK(led_frames == frames && led_is(10, 0, 0, 40) && led_is(0, 0, 0, 0),
        "effects paused during the test");
  light_info();
  CHECK(out[10] == SL_ST_TEST, "state test over a saved block");
  CHECK(light_off() == 0 && led_n == 68 && leds_dark(0, 68), "off: dark first");
  loop_ms(SL_SETTLE_MS);
  CHECK(led_n == 68 && led_is(0, 128, 100, 0) && led_is(1, 50, 50, 50) &&
            led_is(67, 10, 20, 30) && leds_dark(10, 11),
        "off: the effect's colours come back");
  light_info();
  CHECK(out[10] == SL_ST_LIT && pin_mode[PA10] == SA_MODE_LOW, "lit again");

  // Persistence: power cycle, the lights load with the wiring
  static uint8_t keep[SA_PAGE_SIZE];
  memcpy(keep, light_page, sizeof(keep));
  reset_lit(&board_ry);
  memcpy(light_page, keep, sizeof(keep));
  sa_test_reload();
  rgb_driver_init();
  loop_ms(SL_SETTLE_MS);
  CHECK(sl_block_written() != NULL && led_frames == 1 && led_n == 68 && leds_dark(0, 68),
        "after a power cycle: lit, one dark frame");
  light_info();
  CHECK(out[10] == SL_ST_LIT && pin_mode[PA10] == SA_MODE_LOW, "lit after the power cycle");
  rgb_driver_set(5, 1, 2, 3);
  loop_ms(1);
  CHECK(led_is(5, 1, 2, 3), "effects drive the reloaded chain");

  // At power-up the data pin held by something: not lit, never driven
  reset_lit(&board_ry);
  memcpy(light_page, keep, sizeof(keep));
  ext[PA10] = 1;
  rgb_driver_init();
  light_info();
  CHECK(out[3] == 1 && out[10] == SL_ST_UNUSED && out[11] == SL_E_DATA_DRIVE &&
            led_frames == 0 && contention == 0,
        "held data pin at power-up: saved block not used (%u %u)", out[10], out[11]);
  CHECK(sl_rt_count == 0, "no layout for the effects");
  ext[PA10] = -1;
  // A damaged light page
  reset_lit(&board_ry);
  memcpy(light_page, keep, sizeof(keep));
  light_page[40] ^= 0x10;
  rgb_driver_init();
  light_info();
  CHECK(out[3] == 0 && out[10] == SL_ST_DAMAGED && out[11] == SL_E_CHECK &&
            led_frames == 0 && pin_mode[PA10] == SA_MODE_FLOAT,
        "damaged light page: dark, PA10 untouched (%u %u)", out[10], out[11]);

  // The saved key wiring's pins are off limits (data and power)
  reset_lit(&board_ry);
  analog_init();
  rgb_driver_init();
  {
    sa_scan_t sc = ry_scan(false);
    sc.clock = PA10; // a wiring whose counter clock is on PA10
    sa_block_t wb;
    blank_block(&wb, &sc, 100);
    int k = 0;
    for (int c = 0; c < R_COLS && k < 100; c++)
      for (int r = 0; r < R_ROWS && k < 100; r++)
        wb.key_site[k++] = SA_SITE(c, r, 0);
    seal(&wb);
    CHECK(commit(&wb) == 0, "a wiring using PA10 commits");
    CHECK(light_test(PA10, SA_NONE, 0, 4, 0, 4, 1, 1, 1, 0) == 1,
          "test on a wiring pin refused");
    CHECK(light_commit(&good) == SL_E_WIRING, "light block on a wiring pin (%u)", out[1]);
    // the real wiring: power pin on its counter reset (PA4) or input (PA2)
    const sa_scan_t s2 = ry_scan(false);
    blank_block(&wb, &s2, 100);
    k = 0;
    for (int c = 0; c < R_COLS && k < 100; c++)
      for (int r = 0; r < R_ROWS && k < 100; r++)
        wb.key_site[k++] = SA_SITE(c, r, 0);
    seal(&wb);
    CHECK(commit(&wb) == 0, "the usual wiring commits");
    sa_test_reload();
    CHECK(sa_block_state() == 1, "scanning");
    CHECK(light_test(PA10, SA_PIN(0, 4), SA_MODE_PULL_UP, 4, 0, 4, 1, 1, 1, 0) == 1,
          "power pin on the counter reset refused");
    CHECK(light_test(PA10, SA_PIN(0, 2), SA_MODE_PULL_UP, 4, 0, 4, 1, 1, 1, 0) == 1,
          "power pin on a sensor input refused");
    bad = good;
    bad.power_pin = SA_PIN(2, 7);
    bad.power_mode = SA_MODE_PULL_DOWN;
    light_seal(&bad);
    CHECK(light_commit(&bad) == SL_E_WIRING, "power pin on a select pin (%u)", out[1]);
    // While the keys scan, the lights work on their own pins
    CHECK(light_commit(&good) == SL_OK, "light block next to a scanning wiring");
    analog_task();
    CHECK(sa_block_state() == 1 && pin_mode[PA10] == SA_MODE_LOW, "both at once");
  }

  // The key finder never touches the lights' pins, and nothing is sent while it runs
  memset(in, 0, sizeof(in));
  in[0] = 0xDF;
  in[1] = 3;
  CHECK(cmd() && out[1] == 0, "wiring forgotten");
  // (PB14 / PB15 are the other USB pair: the pretend board forbids them)
  memset(in, 0, sizeof(in));
  in[0] = 0xDE;
  in[1] = 5;
  in[3 + SA_PIN(1, 14) / 8] |= (uint8_t)(1u << (SA_PIN(1, 14) % 8));
  in[3 + SA_PIN(1, 15) / 8] |= (uint8_t)(1u << (SA_PIN(1, 15) % 8));
  CHECK(cmd() && out[1] == 0, "universal finder started");
  frames = led_frames;
  rgb_driver_set(2, 9, 9, 9);
  rgb_driver_flush();
  CHECK(led_frames == frames, "nothing sent while the finder is about to run");
  CHECK(!light(0, NULL, 0) && out[1] == SA_E_BUSY_CODE, "light ops busy while it runs");
  contention = 0;
  sa_test_task();
  CHECK(pin_mode[PA10] == SA_MODE_LOW && contention == 0,
        "the finder left PA10 to the lights");
  rgb_driver_flush();
  CHECK(led_frames == frames + 1 && led_is(2, 9, 9, 9), "sent once the finder is done");

  // Forget: dark, page erased, PA10 let go
  CHECK(light_forget() == SL_OK, "forget");
  blank = true;
  for (uint32_t i = 0; i < SA_PAGE_SIZE; i++)
    blank &= light_page[i] == 0xFF;
  CHECK(blank && leds_dark(0, 68) && pin_mode[PA10] == SA_MODE_PULL_DOWN,
        "forgotten: page blank, LEDs dark, PA10 let go");
  light_info();
  CHECK(out[3] == 0 && out[10] == SL_ST_NONE && sl_rt_count == 0, "nothing saved after forget");
  frames = led_frames;
  rgb_driver_set(0, 9, 9, 9);
  rgb_driver_flush();
  CHECK(led_frames == frames, "no light block: effects send nothing");

  // A build without a light page
  light_page_present = false;
  light_info();
  CHECK(out[1] == 0, "no light page: driver not present");
  CHECK(light_test(PA10, SA_NONE, 0, 4, 0, 4, 1, 1, 1, 0) == 1, "test refused");
  CHECK(light_commit(&good) == SL_E_NO_PAGE, "commit refused");
  CHECK(light_forget() == SL_E_NO_PAGE, "forget refused");
  light_page_present = true;
  {
    const uint8_t a[1] = {0};
    memset(in, 0, sizeof(in));
    in[0] = 0xDE;
    in[1] = SL_SCAN_OP + SL_NUM_OPS;
    memcpy(&in[2], a, 1);
    CHECK(!cmd(), "SCAN op 20 refused");
  }
  CHECK(contention == 0 && forbidden == 0 && led_faults == 0, "pin safety (lighting) %d %d %d",
        contention, forbidden, led_faults);
}

//--------------------------------------------------------------------+
// An LED driver chip (AW20216S on SPI3), as the MAD Light 60 HE has it
//--------------------------------------------------------------------+

static uint8_t chip_commit(const sl_page_t *p) {
  const uint8_t *b = (const uint8_t *)p;
  for (uint32_t off = 0; off < sizeof(*p); off += 56) {
    uint8_t a[59];
    a[0] = (uint8_t)off;
    a[1] = (uint8_t)(off >> 8);
    a[2] = (uint8_t)(sizeof(*p) - off < 56 ? sizeof(*p) - off : 56);
    memcpy(&a[3], b + off, a[2]);
    CHECK(light(3, a, (uint8_t)(3 + a[2])), "chip stage chunk");
  }
  CHECK(light(4, NULL, 0), "chip commit answered");
  return out[1];
}

static void chip_seal(sl_page_t *p) {
  light_seal(&p->b);
  p->c.check = sa_fnv1a(&p->c, offsetof(sl_chip_t, check));
}

static sl_page_t chip_page(void) {
  sl_page_t p;
  memset(&p, 0, sizeof(p));
  p.b = light_block(65);
  p.b.order = SL_ORDER_CHIP;
  p.b.data_pin = AW_MOSI;
  p.b.power_pin = AW_EN;
  p.b.power_mode = SA_MODE_HIGH;
  p.b.max_brightness = 255;
  memcpy(p.c.magic, SL_CHIP_MAGIC, 4);
  p.c.kind = SL_CHIP_AW20216S;
  p.c.cs_pin = AW_CS;
  p.c.sck_pin = AW_SCK;
  p.c.miso_pin = AW_MISO;
  p.c.global_current = 80;
  p.c.scaling = 200;
  // Each LED three registers of its own, in an order that shows a mix-up
  for (uint32_t i = 0; i < 65; i++)
    for (uint32_t j = 0; j < 3; j++)
      p.c.reg[i][j] = (uint8_t)(215 - i * 3 - j);
  chip_seal(&p);
  return p;
}

static bool chip_led_is(const sl_page_t *p, int i, uint8_t r, uint8_t g, uint8_t b) {
  const uint8_t *x = p->c.reg[i];
  return aw_reg[1][x[0]] == r && aw_reg[1][x[1]] == g && aw_reg[1][x[2]] == b;
}

static bool chip_dark(void) {
  for (int i = 0; i < 216; i++)
    if (aw_level((uint8_t)i))
      return false;
  return true;
}

static void test_light_chip(void) {
  reset_chip(&board_ml60);
  analog_init();
  rgb_driver_init();
  const sl_page_t good = chip_page();
  sl_page_t bad;

  // Refused: nothing written, no pin moved
#define REFUSED(reason, what)                                         \
  CHECK(chip_commit(&bad) == (reason) && light_page[0] == 0xFF &&     \
            aw_resets == 0 && pin_mode[AW_EN] == SA_MODE_FLOAT,       \
        "refused: %s (%u)", what, out[1])
  bad = good, bad.c.magic[0] = 'X', chip_seal(&bad);
  REFUSED(SL_E_CHIP, "chip magic");
  bad = good, bad.c.kind = 2, chip_seal(&bad);
  REFUSED(SL_E_CHIP, "chip kind");
  bad = good, bad.c.reg[64][2] = 216, chip_seal(&bad);
  REFUSED(SL_E_CHIP, "a register past 215");
  bad = good, bad.c.scaling ^= 1;
  REFUSED(SL_E_CHIP, "chip check word");
  bad = good, bad.b.data_pin = PA10, chip_seal(&bad);
  REFUSED(SL_E_DATA_PIN, "data on PA10");
  bad = good, bad.c.sck_pin = SA_PIN(2, 9), chip_seal(&bad);
  REFUSED(SL_E_DATA_PIN, "clock on PC9");
  bad = good, bad.c.cs_pin = AW_SCK, chip_seal(&bad);
  REFUSED(SL_E_DATA_PIN, "select on the clock");
  bad = good, bad.c.cs_pin = SA_PIN(0, 13), chip_seal(&bad);
  REFUSED(SL_E_DATA_PIN, "select on SWD");
  bad = good, bad.b.power_pin = AW_CS, chip_seal(&bad);
  REFUSED(SL_E_POWER_PIN, "enable on the select");
  bad = good;
  ext[AW_CS] = 0;
  REFUSED(SL_E_CHIP_DRIVE, "select held");
  ext[AW_CS] = -1;
  ext[AW_SCK] = 1;
  REFUSED(SL_E_CHIP_DRIVE, "clock held");
  ext[AW_SCK] = -1;
  ext[AW_MOSI] = 1;
  REFUSED(SL_E_DATA_DRIVE, "data held");
  ext[AW_MOSI] = -1;
  ext[AW_EN] = 0;
  REFUSED(SL_E_POWER_DRIVE, "enable held");
  ext[AW_EN] = -1;
#undef REFUSED

  // Good: written, read back, the chip set up as the stock firmware does
  CHECK(chip_commit(&good) == SL_OK, "chip block commits (%u)", out[1]);
  CHECK(memcmp(light_page, &good, sizeof(good)) == 0, "light page holds both parts");
  CHECK(aw_frames == 0 && chip_dark(), "dark before the settle");
  light_info();
  CHECK(out[10] == SL_ST_LIT && out[14] == 255, "not asked yet (%u)", out[14]);
  loop_ms(SL_SETTLE_MS);
  CHECK(aw_reg[0][0] == 0xB1 && aw_reg[0][1] == 80 && aw_reg[0][0x46] == 2,
        "chip on, its current and low power set");
  {
    bool all = true;
    for (int i = 0; i < 216; i++)
      all &= aw_reg[2][i] == 200;
    CHECK(all, "all 216 scalings");
  }
  CHECK(aw_frames == 1 && chip_dark(), "first frame dark (%d)", aw_frames);
  light_info();
  CHECK(out[3] == 1 && out[4] == AW_MOSI && out[5] == AW_EN && out[7] == 65 &&
            out[8] == SL_ORDER_CHIP && out[10] == SL_ST_LIT && out[14] == 1,
        "info: lit, the chip answered (%u %u %u)", out[8], out[10], out[14]);

  // Effect colours on each LED's own registers
  loop_ms(SL_BOOT_RESEND_MS + 100);
  int frames = aw_frames;
  loop_ms(50);
  CHECK(aw_frames == frames, "nothing changed: nothing sent after the first 2 s");
  for (int i = 0; i < 65; i++)
    rgb_driver_set((uint8_t)i, (uint8_t)(i + 1), (uint8_t)(100 + i), (uint8_t)(200 - i));
  rgb_driver_set(65, 255, 255, 255);
  rgb_driver_flush();
  bool all = aw_frames == frames + 1;
  for (int i = 0; i < 65; i++)
    all &= chip_led_is(&good, i, (uint8_t)(i + 1), (uint8_t)(100 + i), (uint8_t)(200 - i));
  CHECK(all, "65 LEDs, each on its own registers");
  for (int i = 0; i <= 20; i++)
    all &= aw_reg[1][i] == 0;
  CHECK(all, "registers of no LED stay 0");

  // The keys' pins and the lights' pins keep apart
  for (int i = 0; i < 5; i++) {
    static const uint8_t mine[5] = {AW_CS, AW_EN, AW_SCK, AW_MISO, AW_MOSI};
    CHECK(sl_pin_owned(mine[i]) && !sw_hw_pin_usable(mine[i]), "light pin %u held", mine[i]);
  }

  // A WS2812 test over it: the chip goes dark and lets go, then comes back
  CHECK(light_test(PA10, SA_NONE, 0, 4, 0, 4, 1, 2, 3, 0) == 0, "WS2812 test");
  CHECK(pin_mode[AW_EN] == SA_MODE_FLOAT && chip_dark() && !sl_pin_owned(AW_SCK),
        "chip let go for the test");
  CHECK(light_off() == 0, "off");
  loop_ms(SL_SETTLE_MS);
  CHECK(chip_led_is(&good, 64, 65, 164, 136) && aw_level(good.c.reg[64][1]) > 0,
        "the effect's colours come back");

  // Power cycle; then with no chip answering
  static uint8_t keep[SA_PAGE_SIZE];
  memcpy(keep, light_page, sizeof(keep));
  CHECK(aw_faults == 0 && led_faults == 0 && contention == 0 && forbidden == 0,
        "chip messages and pins clean (%d %d %d %d)", aw_faults, led_faults, contention,
        forbidden);
  for (int there = 1; there >= 0; there--) {
    reset_chip(&board_ml60);
    memcpy(light_page, keep, sizeof(keep));
    aw_there = there;
    sa_test_reload();
    rgb_driver_init();
    loop_ms(SL_SETTLE_MS + 1);
    light_info();
    CHECK(out[10] == SL_ST_LIT && out[14] == there, "after power-up: answered %u, want %d",
          out[14], there);
    CHECK(aw_faults == 0 && contention == 0, "clean start");
  }
  aw_there = true;

  // Its page damaged in the chip part: dark, no pin moved
  reset_chip(&board_ml60);
  memcpy(light_page, keep, sizeof(keep));
  light_page[600] ^= 1;
  rgb_driver_init();
  light_info();
  CHECK(out[3] == 0 && out[10] == SL_ST_DAMAGED && out[11] == SL_E_CHIP &&
            pin_mode[AW_EN] == SA_MODE_FLOAT,
        "damaged chip part: dark (%u %u)", out[10], out[11]);

  // Forget; then a WS2812 block takes its place
  CHECK(chip_commit(&good) == SL_OK, "commits over a damaged page");
  loop_ms(SL_SETTLE_MS);
  CHECK(light_forget() == SL_OK && chip_dark() && light_page[600] == 0xFF &&
            pin_mode[AW_EN] == SA_MODE_FLOAT && pin_mode[AW_CS] == SA_MODE_PULL_UP,
        "forgotten: dark, pins let go");
  const sl_block_t chain = light_block(10);
  CHECK(light_commit(&chain) == SL_OK && light_page[600] == 0xFF, "a WS2812 block after it");
  loop_ms(SL_SETTLE_MS);
  CHECK(leds_pin() == PA10 && aw_faults == 0 && contention == 0 && forbidden == 0,
        "WS2812 again (%d %d %d)", aw_faults, contention, forbidden);
}

// The test's probe, settle, resend and bit-bang sender (SCAN op 14 in[12..13],
// out[2..3]) and the saved block's bit-bang bit, on a pretend LED supply that
// is on only while PB13 is push-pull high (sa_fake_leds.c, the default)
#define PB13 SA_PIN(1, 13)
#define PC10 SA_PIN(2, 10)

static uint8_t light_test2(uint8_t data, uint8_t power, uint8_t mode,
                           uint8_t count, uint8_t first, uint8_t n, uint8_t r,
                           uint8_t g, uint8_t b, uint8_t order, uint8_t flags,
                           uint8_t settle) {
  const uint8_t a[12] = {data, power, mode, count, first, n, r, g, b, order, flags, settle};
  CHECK(light(1, a, sizeof(a)), "light test answered");
  return out[1];
}

static uint8_t light_probe(uint8_t power, uint8_t mode, uint8_t settle) {
  return light_test2(PA10, power, mode, 0, 0, 0, 0, 0, 0, 0, SL_TF_PROBE, settle);
}

// Frames from..to-1 sent lo..hi us after the one before (the driver counts
// whole milliseconds)
static bool sent_gaps(int from, int to, uint32_t lo, uint32_t hi) {
  for (int k = from + 1; k < to; k++) {
    const uint32_t d = led_sent_us[k % LED_SENT_LOG] - led_sent_us[(k - 1) % LED_SENT_LOG];
    if (d < lo || d > hi) {
      printf("  frame %d came %u us after the one before\n", k, d);
      return false;
    }
  }
  return true;
}

static void test_light_rail(void) {
  // SA_FAKE_LIGHT_POWER moves the pretend supply's switch
  setenv("SA_FAKE_LIGHT_POWER", "42:1", 1);
  reset_chip(&board_ry);
  CHECK(led_rail_pin == PC10 && led_rail_mode == SA_MODE_PULL_UP, "SA_FAKE_LIGHT_POWER=42:1");
  setenv("SA_FAKE_LIGHT_POWER", "none", 1);
  reset_chip(&board_ry);
  CHECK(leds_rail_on(), "SA_FAKE_LIGHT_POWER=none: always on");
  setenv("SA_FAKE_LIGHT_POWER", "off", 1);
  reset_chip(&board_ry);
  pin_mode[PB13] = SA_MODE_HIGH;
  CHECK(!leds_rail_on(), "SA_FAKE_LIGHT_POWER=off: never on");
  unsetenv("SA_FAKE_LIGHT_POWER");
  reset_chip(&board_ry);
  analog_init();
  sl_init();
  CHECK(led_rail_pin == PB13 && led_rail_mode == SA_MODE_HIGH && !leds_rail_on(),
        "pretend LED supply: PB13 push-pull high, off");

  // Info with nothing saved: no stale bytes (the chip's reply buffer is not
  // cleared for us)
  {
    uint8_t i2[64] = {0xDE, SL_SCAN_OP}, o[64];
    memset(o, 0xA5, sizeof(o));
    sl_command(0, i2, o);
    CHECK(o[3] == 0 && o[4] == SA_NONE && o[5] == SA_NONE && o[6] == 0 && o[7] == 0 &&
              o[8] == 0 && o[9] == 0,
          "info, no block: data 255 power 255 mode 0 count 0 order 0 max 0 (%u %u %u %u %u %u)",
          o[4], o[5], o[6], o[7], o[8], o[9]);
  }

  // The bit-bang times at the chip's 216 MHz (soul_at32_hw.c)
  CHECK(SL_BB_CYC(SL_BB_T0H_NS, 216000000) == 76 && SL_BB_CYC(SL_BB_T1H_NS, 216000000) == 173 &&
            SL_BB_CYC(SL_BB_BIT_NS, 216000000) == 270,
        "bit-bang: T0H 76, T1H 173, bit 270 cycles at 216 MHz");

  // Probe: no frame, PA10's pull-up before and after the power pin
  int sent = led_sent;
  uint32_t t0 = now_us;
  CHECK(light_probe(SA_NONE, 0, 0) == 0 && out[3] == 0 && out[2] == 0,
        "probe, no power pin: low before and after (%u %u)", out[3], out[2]);
  CHECK(led_sent == sent && leds_pin() == SA_NONE && pin_mode[PA10] == SA_MODE_PULL_UP,
        "probe sends nothing; PA10 held with its pull-up");
  CHECK(now_us - t0 >= 1000 + SL_SETTLE_MS * 1000 && now_us - t0 < 1000 + SL_SETTLE_MS * 1000 + 2000,
        "probe: 1 ms, then the default settle (%u us)", now_us - t0);
  light_info();
  CHECK(out[10] == SL_ST_TEST, "probe: state test");
  CHECK(!pa10_usable_in_info(), "the probe holds PA10: the key finder can't touch it");
  t0 = now_us;
  CHECK(light_probe(PC10, SA_MODE_HIGH, 10) == 0 && out[3] == 0 && out[2] == 0 &&
            pin_mode[PC10] == SA_MODE_HIGH,
        "probe, wrong pin PC10 high: low, low; PC10 kept high (%u %u)", out[3], out[2]);
  CHECK(now_us - t0 >= 1000 + 10000 && now_us - t0 < 1000 + 10000 + 2000,
        "probe: settle 10 ms (%u us)", now_us - t0);
  CHECK(light_probe(PB13, SA_MODE_PULL_UP, 1) == 0 && out[3] == 0 && out[2] == 0 &&
            pin_mode[PC10] == SA_MODE_FLOAT,
        "probe, PB13 pull-up: low, low (the last probe's pin let go)");
  t0 = now_us;
  CHECK(light_probe(PB13, SA_MODE_HIGH, 255) == 0 && out[3] == 0 && out[2] == 1,
        "probe, PB13 high: low before, HIGH after (%u %u)", out[3], out[2]);
  CHECK(now_us - t0 >= 1000 + SL_SETTLE_MAX * 1000 && now_us - t0 < 1000 + SL_SETTLE_MAX * 1000 + 2000,
        "probe: settle capped at 250 ms (%u us)", now_us - t0);
  CHECK(pin_mode[PB13] == SA_MODE_HIGH && leds_rail_on() && led_sent == sent,
        "the probe keeps the supply on, still no frame");
  CHECK(light_test2(PA10, PB13, SA_MODE_HIGH, 0, 0, 0, 0, 0, 0, 0, SL_TF_PROBE | SL_TF_BITBANG, 1) == 0 &&
            out[3] == 0 && out[2] == 1 && led_sent == sent,
        "probe with the bit-bang flag: still no frame, the next test starts from off (%u)", out[3]);
  CHECK(light_off() == 0 && pin_mode[PB13] == SA_MODE_FLOAT &&
            pin_mode[PA10] == SA_MODE_PULL_DOWN && !leds_rail_on() && led_sent == sent,
        "off after a probe: PB13 floats, PA10 pull-down, nothing sent");
  light_info();
  CHECK(out[10] == SL_ST_NONE && pa10_usable_in_info(), "after the probe: no lights, PA10 free");

  // A normal test on the wrong power pin: sent, but the LEDs have no supply
  int frames = led_frames;
  CHECK(light_test2(PA10, PC10, SA_MODE_HIGH, 8, 0, 8, 20, 0, 0, 0, 0, 0) == 0 &&
            out[3] == 0 && out[2] == 0,
        "test, PC10 high: ok, PA10 low before and after (%u %u)", out[3], out[2]);
  CHECK(led_sent == sent + 1 && led_frames == frames && led_n == 0,
        "the frame went out, nothing lit (no supply)");
  // The right one: settle, then the frame
  t0 = now_us;
  sent = led_sent;
  CHECK(light_test2(PA10, PB13, SA_MODE_HIGH, 8, 2, 2, 30, 0, 9, 0, 0, 20) == 0 &&
            out[3] == 0 && out[2] == 1,
        "test, PB13 high: low before, high after (%u %u)", out[3], out[2]);
  CHECK(led_frames == frames + 1 && led_n == 8 && led_is(2, 30, 0, 9) && led_is(3, 30, 0, 9) &&
            leds_dark(4, 8) && leds_dark(0, 2),
        "test lit with the supply on");
  CHECK(led_sent == sent + 2 && led_sent_us[(led_sent - 1) % LED_SENT_LOG] - t0 >= 21000,
        "the last test's dark frame, then this one after the 20 ms settle (%u us)",
        led_sent_us[(led_sent - 1) % LED_SENT_LOG] - t0);
  // Sent again every 20 ms while it shows, by the main loop
  sent = led_sent;
  loop_ms(205);
  CHECK(led_sent == sent + 10 && sent_gaps(sent - 1, led_sent, 20000, 21000) &&
            led_is(2, 30, 0, 9) && led_faults == 0,
        "resent every 20 ms while the test shows (%d in 205 ms)", led_sent - sent);
  // The supply glitches: the next resend lights the LEDs again
  pin_mode[PB13] = SA_MODE_FLOAT;
  leds_pins_changed();
  CHECK(led_n == 0 && leds_dark(0, 8), "supply off: the LEDs forget");
  pin_mode[PB13] = SA_MODE_HIGH;
  leds_pins_changed();
  loop_ms(21);
  CHECK(led_n == 8 && led_is(2, 30, 0, 9), "back on: the resend lights them again");
  // Off: one dark frame, then nothing
  CHECK(light_off() == 0 && leds_dark(0, 8) && !leds_rail_on(), "off: dark, supply off");
  sent = led_sent;
  loop_ms(100);
  CHECK(led_sent == sent, "no resends after off");

  // Bit-bang: the same bytes, the CPU times them; PA10 changes hands both ways
  int bb = led_bb_frames, starts = led_starts;
  CHECK(light_test2(PA10, PB13, SA_MODE_HIGH, 6, 0, 6, 1, 2, 3, SL_ORDER_RGB, SL_TF_BITBANG, 0) == 0 &&
            out[2] == 1 && leds_bitbang() && led_bb_frames == bb + 1 && led_n == 6,
        "bit-bang test: sent by the CPU (%d)", led_bb_frames - bb);
  CHECK(led_wire[0][0] == 1 && led_wire[0][1] == 2 && led_wire[0][2] == 3 && led_wire[5][2] == 3,
        "bit-bang: RGB order on the wire");
  loop_ms(41);
  CHECK(led_bb_frames == bb + 3, "bit-bang resent every 20 ms too (%d)", led_bb_frames - bb);
  CHECK(light_test2(PA10, PB13, SA_MODE_HIGH, 6, 0, 1, 7, 7, 7, 0, 0, 0) == 0 &&
            !leds_bitbang() && led_bb_frames == bb + 4 && led_starts == starts + 2 &&
            led_is(0, 7, 7, 7) && leds_dark(1, 6),
        "back to SPI: the bit-bang test went dark, SPI took PA10 (%d %d)", led_bb_frames - bb,
        led_starts - starts);
  CHECK(light_test2(PA10, PB13, SA_MODE_HIGH, 6, 0, 1, 7, 0, 0, 0, SL_TF_BITBANG, 0) == 0 &&
            leds_bitbang() && led_is(0, 7, 0, 0),
        "and SPI to bit-bang");
  CHECK(light_test2(PA10, PB13, SA_MODE_HIGH, 128, 0, 128, 255, 255, 255, 0, SL_TF_BITBANG, 0) == 0,
        "bit-bang, all 128 at full");
  {
    int sum = 0;
    bool capped = true;
    for (int i = 0; i < led_n; i++)
      for (int j = 0; j < 3; j++) {
        sum += led_rgb[i][j];
        capped &= led_rgb[i][j] <= SL_TEST_MAX;
      }
    CHECK(led_n == 128 && capped && sum <= SL_TEST_BUDGET, "bit-bang: the same caps (%d)", sum);
  }
  light_off();

  // Refusals and failures fill the levels they got to
  ext[PB13] = 0;
  CHECK(light_test2(PA10, PB13, SA_MODE_HIGH, 4, 0, 4, 1, 1, 1, 0, 0, 0) == 3 &&
            out[3] == 0 && out[2] == SA_NONE && pin_mode[PB13] == SA_MODE_FLOAT,
        "push-pull PB13 held: status 3, before read, after not (%u %u)", out[3], out[2]);
  CHECK(light_probe(PB13, SA_MODE_HIGH, 0) == 3, "a probe's push-pull power pin gets the drive check too");
  ext[PB13] = -1;
  ext[PA10] = 1;
  CHECK(light_test2(PA10, SA_NONE, 0, 4, 0, 4, 1, 1, 1, 0, 0, 0) == 2 && out[3] == 1 &&
            out[2] == 1 && pin_mode[PA10] == SA_MODE_FLOAT,
        "data pin held high: status 2, both levels read (%u %u)", out[3], out[2]);
  ext[PA10] = -1;
  CHECK(light_test2(PA10, SA_NONE, 0, 4, 0, 4, 1, 1, 1, 2, 0, 0) == 1 && out[2] == SA_NONE &&
            out[3] == SA_NONE,
        "test order 2 refused, nothing read");
  CHECK(light_test2(SA_PIN(0, 9), SA_NONE, 0, 0, 0, 0, 0, 0, 0, 0, SL_TF_PROBE, 0) == 1,
        "probe on PA9 refused (not the data pin this build sends on)");
  CHECK(light_test2(PA10, SA_NONE, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0) == 1,
        "a test (not a probe) needs a count");
  CHECK(contention == 0 && forbidden == 0 && led_faults == 0, "pin safety (probe, bit-bang) %d %d %d",
        contention, forbidden, led_faults);

  // A saved block with the bit-bang bit and PB13 high: lit at power-up after
  // the settle, sent again every 20 ms for 2 s, then on change only
  sl_block_t blk = light_block(70);
  blk.power_pin = PB13;
  blk.power_mode = SA_MODE_HIGH;
  blk.order = SL_ORDER_BITBANG | SL_ORDER_RGB;
  light_seal(&blk);
  CHECK(light_commit(&blk) == SL_OK, "a bit-bang block (order 3) commits (%u)", out[1]);
  light_info();
  CHECK(out[8] == 3 && out[5] == PB13 && out[6] == SA_MODE_HIGH && out[10] == SL_ST_LIT,
        "info: order 3, PB13 high, lit (%u)", out[8]);
  static uint8_t keep[SA_PAGE_SIZE];
  memcpy(keep, light_page, sizeof(keep));
  reset_chip(&board_ry);
  memcpy(light_page, keep, sizeof(keep));
  sa_test_reload();
  const uint32_t boot = now_us;
  rgb_driver_init();
  CHECK(pin_mode[PB13] == SA_MODE_HIGH && leds_bitbang() && led_sent == 0 &&
            now_us - boot < 5000,
        "power-up: supply on, bit-bang output, nothing sent yet, no long wait (%u us)",
        now_us - boot);
  rgb_driver_set(0, 0, 0, 40);
  loop_ms(SL_SETTLE_MS - 3);
  CHECK(led_sent == 0, "nothing before the 50 ms settle");
  loop_ms(4);
  CHECK(led_sent == 1 && led_frames == 1 && led_bb_frames == 1 && led_n == 70 &&
            led_is(0, 0, 0, 40) && led_wire[0][2] == 40,
        "first frame after the settle, by the bit-bang sender (%d)", led_sent);
  loop_ms(SL_BOOT_RESEND_MS + 100);
  CHECK(led_sent >= 100 && led_sent <= 102 && sent_gaps(0, led_sent, 19000, 21500),
        "resent every 20 ms for 2 s after power-up (%d frames)", led_sent);
  sent = led_sent;
  loop_ms(500);
  CHECK(led_sent == sent, "then only on change");
  rgb_driver_set(1, 5, 5, 5);
  loop_ms(1);
  CHECK(led_sent == sent + 1 && led_is(1, 5, 5, 5), "a change goes out");
  CHECK(led_faults == 0 && contention == 0 && forbidden == 0, "pin safety (saved bit-bang)");

  // The same block on the wrong supply pin: frames go, nothing lights
  reset_chip(&board_ry);
  leds_rail(SA_PIN(2, 11), SA_MODE_HIGH);
  memcpy(light_page, keep, sizeof(keep));
  rgb_driver_init();
  loop_ms(SL_SETTLE_MS + 100);
  CHECK(led_sent > 0 && led_frames == 0 && led_n == 0, "supply elsewhere: sent, dark (%d)", led_sent);
  // order bit 1 clear: SPI again
  blk.order = SL_ORDER_GRB;
  light_seal(&blk);
  leds_rail(PB13, SA_MODE_HIGH);
  CHECK(light_commit(&blk) == SL_OK && !leds_bitbang(), "an SPI block (order 0) commits");
  loop_ms(SL_SETTLE_MS);
  CHECK(led_frames > 0 && !leds_bitbang() && led_n == 70, "lit over SPI");
  CHECK(led_faults == 0 && contention == 0 && forbidden == 0, "pin safety (rail)");
}

// The polling rate (include/usb_poll.h): bInterval and the INFO bytes
static void test_polling(void) {
  // fast (high_polling_rate_enabled), slower (poll_slower) -> bInterval on a
  // high-speed link (125 us microframes, 2^(n-1) of them), reports a second
  static const struct {
    bool fast;
    uint8_t slower, interval, khz;
  } t[] = {{true, 0, 1, 8},  {true, 1, 2, 4},  {true, 2, 3, 2},
           {true, 3, 4, 1},  {false, 0, 4, 1}, {false, 2, 4, 1},
           {true, 7, 4, 1}}; // only the 2 bits count
  for (unsigned i = 0; i < sizeof(t) / sizeof(t[0]); i++) {
    const uint8_t iv = usb_poll_interval(true, t[i].fast, t[i].slower);
    CHECK(iv == t[i].interval && 8000u / (1u << (iv - 1)) == t[i].khz * 1000u,
          "high speed, fast %d slower %u: bInterval %u", t[i].fast,
          t[i].slower, iv);
    CHECK(usb_poll_khz(true, t[i].fast, t[i].slower) == t[i].khz,
          "high speed: %u kHz", t[i].khz);
    // Full speed counts 1 ms frames: 1000 Hz, whatever is saved
    CHECK(usb_poll_interval(false, t[i].fast, t[i].slower) == 1 &&
              usb_poll_khz(false, t[i].fast, t[i].slower) == 1,
          "full speed: 1000 Hz whatever is saved");
  }
  CHECK(USB_POLL_OPTION_BITS == (1u << 2 | 3u << 12),
        "the option bits: high_polling_rate_enabled, poll_slower");
  // INFO [40..43]: this pretend board is on the full-speed port
  reset_chip(&board_ry);
  analog_init();
  memset(in, 0, sizeof(in));
  in[0] = 0xD8;
  CHECK(cmd(), "info");
  CHECK(out[3] == SA_USB_FS && out[40] == 1 && out[41] == 1 &&
            (out[42] | out[43] << 8) == 930,
        "info: full speed, 1000 Hz, 930 key reads a second (%u %u %u)",
        out[40], out[41], out[42] | out[43] << 8);
  CHECK(out[28] == 3 && out[29] == 0 && out[39] == 0,
        "info: the bytes between the finder's and the rate's stay 0");
}

// r6 (B3 #1): a counter stage with a flush (period) over the phase sync's
// table (SW_MAX_STATES * 2) wrote up to 500 bytes past it on the stack, at
// every start once such a block was committed. Refused now: the working
// block (SCAN op 9) and the saved pages (the start runs without it). Also
// sw_sync on more keys than the wiring holds.
static void r6_counter_wiring(sw_wiring_t *w, uint8_t flush) {
  memset(w, 0, sizeof(*w));
  w->nstages = 1;
  w->nkeys = 1;
  w->src.kind = SW_SRC_ADC;
  w->src.ninputs = 1;
  w->src.ch[0] = v2_inputs[0];
  w->src.ref_ch = SW_NONE;
  sw_stage_t *s = &w->stage[0];
  s->kind = SW_STAGE_COUNTER;
  s->flags = SW_SF_SYNC;
  s->states = 8;
  s->settle_us = 1;
  s->flush = flush;
  s->clock = SA_PIN(1, 3);
  s->data = s->reset = s->latch = SW_NONE;
  memset(s->pins, SW_NONE, sizeof(s->pins));
  w->key_site[0] = 0;
}

static void test_r6_counter_flush(void) {
  sw_wiring_t w;
  for (int big = 0; big <= 1; big++) {
    const uint8_t flush = big ? 255 : SW_MAX_STATES * 2;
    reset_chip(&board_v2);
    memset(page, 0xFF, sizeof(page));
    memset(wire_page, 0xFF, sizeof(wire_page));
    sa_test_reload();
    r6_counter_wiring(&w, flush);
    // SCAN op 8: the working block, 56 bytes at a time; op 9: scan it
    bool sent = true;
    for (unsigned off = 0; off < sizeof(w); off += 56) {
      const unsigned n = sizeof(w) - off < 56 ? sizeof(w) - off : 56;
      memset(in, 0, sizeof(in));
      in[0] = 0xDE, in[1] = 8, in[2] = off & 255, in[3] = (uint8_t)(off >> 8);
      in[4] = (uint8_t)n;
      memcpy(&in[5], (const uint8_t *)&w + off, n);
      sent &= cmd();
    }
    CHECK(sent, "r6 counter flush %u: SCAN op 8 takes the block", flush);
    memset(in, 0, sizeof(in));
    in[0] = 0xDE, in[1] = 9, in[2] = 0;
    cmd();
    if (big)
      CHECK(out[1] == SA_E_WIRE_CODE && out[4] == SW_E_STAGE,
            "r6 counter flush 255: SCAN op 9 refuses it (reason %u, detail %u)",
            out[1], out[4]);
    else
      CHECK(out[4] != SW_E_STAGE,
            "r6 counter flush %u (the most): not refused for it (detail %u)",
            flush, out[4]);
    sw_seal(&w);
    CHECK(big ? sw_validate(&w) == SW_E_STAGE : sw_validate(&w) == SW_OK,
          "r6 counter flush %u: sw_validate %u", flush, sw_validate(&w));
  }
  // Committed before (an older build, or written by hand): the start runs
  // without it (state 2) and the stack is left alone
  r6_counter_wiring(&w, 255);
  sw_seal(&w);
  sa_block_t b;
  memset(&b, 0xFF, sizeof(b));
  memcpy(b.magic, SA_MAGIC, 8);
  b.size = sizeof(b);
  b.version = SA_VERSION;
  b.num_keys = 1;
  b.usb_port = 0;
  b.scan.flags = SA_FLAG_WIRE;
  b.key_site[0] = 0;
  b.esc_key = b.caps_key = b.key_a = b.key_d = b.key_w = b.key_s = SA_NONE;
  memset(b.name, 0, sizeof(b.name));
  b.check = sa_fnv1a(&b, offsetof(sa_block_t, check));
  reset_chip(&board_v2);
  memset(page, 0xFF, sizeof(page));
  memset(wire_page, 0xFF, sizeof(wire_page));
  memcpy(page, &b, sizeof(b));
  memcpy(wire_page, &w, sizeof(w));
  sa_test_reload();
  CHECK(sa_block_state() == 2, "r6 counter flush 255 in the pages: start without it (state %u)",
        sa_block_state());
  // sw_sync on a wiring with more keys than it holds: refused, nothing read
  r6_counter_wiring(&w, 16);
  w.nkeys = 200;
  sw_walk_t walk;
  memset(&walk, 0, sizeof(walk));
  walk.w = &w;
  CHECK(sw_sync(&walk) == SW_E_KEYS, "r6: sw_sync with 200 keys refused");
  reset_chip(&board_ry);
  memset(page, 0xFF, sizeof(page));
  memset(wire_page, 0xFF, sizeof(wire_page));
  sa_test_reload();
}

int main(int argc, char **argv) {
  if (argc > 1)
    return check_file(argv[1], argc > 2 ? argv[2] : NULL);
  static const model_t *first = &board_ry;
  model = first;
  test_info_and_pins();
  test_plan_checks();
  test_finder_rongyuan();
  test_commit_and_scan();
  test_madlions_v2();
  test_rescue();
  test_usb_retry();
  test_image_crc();
  test_leave_cmd();
  test_drive_sample();
  test_raw_adc();
  test_universal_rongyuan();
  test_light();
  test_light_chip();
  test_light_rail();
  test_polling();
  test_r6_counter_flush();
  printf("%d checks, %d failed\n", checks, failures);
  return failures ? 1 : 0;
}
