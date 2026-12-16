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
#include "soul_vendor.h"
#include "soul_wiring.h"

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
  printf("%d checks, %d failed\n", checks, failures);
  return failures ? 1 : 0;
}
