/*
 * PC test of the key path behind the matrix (no hardware): layout, the
 * advanced keys, hid, the commands, the settings in flash (wear leveling)
 * and Soul (soul.c, soul_events.c, soul_live.c, core/soul_core.c), on a
 * pretend 68-key board with a pretend USB host (keys_fake.c). The matrix is
 * the test: it sets each key's is_pressed. Run with fw/tests/keys/run.sh.
 *
 * Round 6 audits (B2): a key left down by two Repeat / Grave Escape keys,
 * Duplicate / Reset profile and the per-profile Echo Guard / depth floor
 * bits, profiles taken out of use keeping their Soul settings, the Profile
 * Swap key after fewer profiles, a waiting program profile switch undoing
 * the player's profile key, the Bootloader key dropping settings waiting in
 * RAM. And the USB link numbers (STATS 0xB3, r6): the host wait timed in
 * the USB interrupt, against the polling rate in effect.
 */
#include "advanced_keys.h"
#include "commands.h"
#include "common.h"
#include "deferred_actions.h"
#include "eeconfig.h"
#include "hid.h"
#include "keycodes.h"
#include "keys_fake.h"
#include "layout.h"
#include "matrix.h"
#include "soul.h"
#include "tusb.h"
#include "wear_leveling.h"

#include <stdio.h>
#include <string.h>

static int checks, failures;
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

static void boot(void) {
  memset(flashmem, 0xFF, FLASH_SIZE);
  memset(key_matrix, 0, sizeof(key_matrix));
  wear_leveling_init();
  eeconfig_init();
  soul_init();
  hid_init();
  deferred_action_init();
  advanced_key_init();
  layout_init();
  command_init();
}

// The main loop, 1 ms a pass (the host takes each report at once)
static void tick(int ms) {
  while (ms--) {
    layout_task();
    command_task();
    hid_task();
    fake_usb_task();
    fake_us += 1000;
  }
}
static void press(int k, bool down) {
  key_matrix[k].is_pressed = down;
  key_matrix[k].distance = down ? 200 : 0;
  tick(20);
}
static void setkm(int profile, int key, uint8_t kc) {
  EECONFIG_WRITE_N(profiles[profile].keymap[0][key], &kc, 1);
}
static void cmd(const uint8_t *b, int n) {
  uint8_t p[64] = {0};
  memcpy(p, b, (size_t)n);
  command_enqueue(p, 64);
  command_task();
  tick(1);
}
#define CMD(...)                                                               \
  do {                                                                         \
    const uint8_t c_[] = {__VA_ARGS__};                                        \
    cmd(c_, sizeof(c_));                                                       \
  } while (0)
// Anything down on the PC (modifiers or any key bit)
static int host_any(void) {
  int b = fake_host_kb[0];
  for (int i = 8; i < 29; i++)
    b |= fake_host_kb[i];
  return b;
}

// B2 #1: two Repeat keys, or two Grave Escape keys, left a key down
static void test_r6_two_repeat_keys(void) {
  boot();
  setkm(0, 1, KC_A);
  setkm(0, 2, SP_REPEAT_KEY);
  setkm(0, 3, SP_REPEAT_KEY);
  setkm(0, 4, SP_GRAVE_ESCAPE);
  setkm(0, 5, SP_GRAVE_ESCAPE);
  setkm(0, 6, KC_LEFT_SHIFT);
  setkm(0, 7, KC_W);
  press(1, 1), press(1, 0);
  press(2, 1), press(7, 1), press(7, 0), press(3, 1), press(2, 0), press(3, 0);
  CHECK(!host_any(), "r6 two Repeat keys, all let go: the PC still has a key down");
  press(4, 1), press(6, 1), press(5, 1), press(6, 0), press(4, 0), press(5, 0);
  CHECK(!host_any(), "r6 two Grave Escape keys (Shift between), all let go: a key stuck");
  // One of each still works
  press(4, 1);
  CHECK(host_any(), "r6 Grave Escape still presses");
  press(4, 0);
  CHECK(!host_any(), "r6 and lets go");
}

// B2 #2: Duplicate / Reset profile and the per-profile Echo Guard off and
// depth floor bits (the commands the program sends)
static void test_r6_profile_bits(void) {
  boot();
  CMD(0xB8, 0, 1, 0);     // profile 0: Echo Guard off
  CMD(0xB9, 3, 0, 1, 40); // profile 0: depth floor on, 40
  CHECK(soul_settings->echo_off == 1 && soul_settings->floor_on == 1,
        "r6 profile bits: set up (%u %u)", soul_settings->echo_off,
        soul_settings->floor_on);
  CMD(COMMAND_DUPLICATE_PROFILE, 1, 0);
  CHECK(soul_settings->echo_off == 3 && soul_settings->floor_on == 3,
        "r6 Duplicate profile 0 to 1: Echo Guard off 0x%x, depth floor 0x%x (0x3)",
        soul_settings->echo_off, soul_settings->floor_on);
  CMD(COMMAND_RESET_PROFILE, 0);
  CHECK(soul_settings->echo_off == 2 && soul_settings->floor_on == 2,
        "r6 Reset profile 0: Echo Guard off 0x%x, depth floor 0x%x (0x2)",
        soul_settings->echo_off, soul_settings->floor_on);
}

// B2 #3, #4: profiles taken out of use start fresh, Soul settings too; the
// Profile Swap key then goes to a profile still in use
static void test_r6_profiles_in_use(void) {
  boot();
  CMD(0xC0 + 18, 3, 1, 3, 40);                // Quick Stop in profile 3
  CMD(0xD0, 3, 1);                            // Lowest point mode in profile 3
  CMD(0xD5, 3, 1 << 3);                       // Tournament mode in profile 3
  CMD(0xC2, 3, 0, 1, 50, 50, 1, 20, 100, 10); // key 0 of profile 3
  CHECK(soul_settings->qstop[3] && soul_settings->lowest[3] &&
            (soul_settings->tourn_profiles & 8) && soul_settings->keys[3][0].top_dz,
        "r6 profiles in use: set up (%u %u 0x%x %u)", soul_settings->qstop[3],
        soul_settings->lowest[3], soul_settings->tourn_profiles,
        soul_settings->keys[3][0].top_dz);
  CMD(COMMAND_SET_IN_USE, 2, 4);
  CMD(COMMAND_SET_IN_USE, 4, 4);
  CHECK(!soul_settings->qstop[3] && !soul_settings->lowest[3] &&
            !(soul_settings->tourn_profiles & 8) && !soul_settings->keys[3][0].top_dz,
        "r6 profile 3 taken out and added back: Quick Stop %u, Lowest point %u, "
        "Tournament 0x%x, top dead zone %u (all 0)", soul_settings->qstop[3],
        soul_settings->lowest[3], soul_settings->tourn_profiles,
        soul_settings->keys[3][0].top_dz);

  boot();
  CMD(0xB0, 2);
  tick(5);
  CMD(0xB0, 0);
  tick(5);
  CMD(COMMAND_SET_IN_USE, 2, 4);
  setkm(0, 10, SP_PROFILE_SWAP);
  setkm(1, 10, SP_PROFILE_SWAP);
  press(10, 1), press(10, 0);
  CHECK(eeconfig->current_profile == 1,
        "r6 Profile Swap with 2 profiles in use (profile 2 used before): on %u (1)",
        eeconfig->current_profile);
}

// B2 #5: a profile switch from the program waiting for the keys to come up
// no longer undoes the profile key the player pressed meanwhile
static void test_r6_pending_profile(void) {
  boot();
  setkm(0, 11, PF(2));
  setkm(0, 1, KC_W);
  key_matrix[1].is_pressed = true; // W held
  tick(20);
  CMD(0xB0, 1); // the game watcher asks for profile 1: waits for W
  tick(200);
  CHECK(eeconfig->current_profile == 0, "r6 pending: still on 0 while W is held");
  press(11, 1), press(11, 0);
  key_matrix[1].is_pressed = false;
  tick(50);
  CHECK(eeconfig->current_profile == 2,
        "r6 pending: the player's profile key picked 2, now on %u",
        eeconfig->current_profile);
  // Without a key from the player the waiting switch still happens
  CMD(0xB0, 0);
  tick(5);
  key_matrix[1].is_pressed = true;
  tick(20);
  CMD(0xB0, 3);
  tick(20);
  key_matrix[1].is_pressed = false;
  tick(20);
  CHECK(eeconfig->current_profile == 3, "r6 pending: the program's switch, on %u (3)",
        eeconfig->current_profile);
}

// B2 #6: the Bootloader key puts settings waiting in RAM into the flash
static void test_r6_boot_key_flush(void) {
  boot();
  setkm(0, 13, SP_BOOT);
  fake_busy = true;
  // A full log while playing: the clean-up waits (writes stay in RAM)
  for (int i = 0; i < 60000; i++) {
    const uint8_t v = (uint8_t)(1 + (i & 1));
    EECONFIG_WRITE_N(profiles[3].keymap[3][5], &v, 1);
  }
  const uint8_t z = KC_Z;
  EECONFIG_WRITE_N(profiles[3].keymap[3][6], &z, 1);
  const int b = fake_boots;
  key_matrix[13].is_pressed = true;
  tick(3);
  CHECK(fake_boots == b + 1, "r6 boot key: the bootloader was asked for");
  key_matrix[13].is_pressed = false;
  fake_busy = false;
  wear_leveling_init(); // what the next start reads from the flash
  CHECK(eeconfig->profiles[3].keymap[3][6] == KC_Z,
        "r6 boot key: the last change is in the flash");
}

//--------------------------------------------------------------------+
// USB link (STATS 0xB3)
//--------------------------------------------------------------------+

typedef struct {
  uint32_t passes, wait_avg, wait_max, missed;
  uint8_t high_speed, khz, flags;
} stats_t;

static stats_t read_stats(void) {
  uint8_t in[64] = {0xB3}, out[64] = {0};
  bool handled = false;
  CHECK(soul_command(in, out, &handled), "STATS answered");
  stats_t s;
  s.passes = (uint32_t)(out[1] | out[2] << 8 | out[3] << 16 | (uint32_t)out[4] << 24);
  s.wait_avg = (uint32_t)(out[11] | out[12] << 8);
  s.wait_max = (uint32_t)(out[13] | out[14] << 8);
  s.missed = (uint32_t)(out[15] | out[16] << 8);
  s.high_speed = out[19];
  s.khz = out[22];
  s.flags = out[23];
  return s;
}

// Main-loop passes of pass_us each, as on Soul AT32: tud_task runs the
// host's callback, then the whole scan (the host polls every poll_us during
// it and takes the report), then the keys and the next report. A key
// changes every pass, so every pass has a report. 1.5 s: one whole window.
static stats_t run_link(uint32_t pass_us, uint32_t poll_us) {
  fake_kb_instant = false;
  setkm(0, 1, KC_A);
  for (uint32_t pass = 0; fake_us % 1000000u || pass < 1500000u / pass_us; pass++) {
    fake_usb_task();
    for (uint32_t t = 0; t < pass_us; t++) {
      fake_us++;
      if (fake_us % poll_us == 0)
        fake_host_take();
    }
    soul_stats_pass();
    key_matrix[1].is_pressed = pass & 1;
    soul_stats_change(fake_us);
    layout_task();
    hid_task();
    if (pass > 100000)
      break;
  }
  fake_kb_instant = true;
  return read_stats();
}

static void test_r6_usb_link(void) {
  boot();
  // Soul AT32 at 8000 Hz: a pass (one whole scan) takes 600 us, the host
  // takes every report at its next poll (125 us)
  fake_high_speed = true;
  stats_t s = run_link(600, 125);
  CHECK(s.passes > 1000 && s.missed == 0 && s.wait_avg <= 125 && s.wait_max <= 130,
        "r6 8000 Hz, 600 us passes, the host on time: %u missed, wait %u us (most %u) in "
        "%u passes", s.missed, s.wait_avg, s.wait_max, s.passes);
  CHECK(s.high_speed == 1 && s.khz == 8 && (s.flags & 1),
        "r6 STATS: high speed %u, %u kHz, flags 0x%x", s.high_speed, s.khz, s.flags);
  // The wait as before: only the main loop's callback, a scan late
  fake_irq_stamp = false;
  stats_t old = run_link(600, 125);
  fake_irq_stamp = true;
  CHECK(old.missed > 500 && old.wait_avg >= 500,
        "r6 (as before: timed in the main loop) %u missed, wait %u us", old.missed,
        old.wait_avg);
  // A host that really skips polls is still seen
  s = run_link(600, 500);
  CHECK(s.missed > 500, "r6 8000 Hz, the host every 500 us: %u missed", s.missed);
  // 1000 Hz saved on a high-speed link: the rate in effect, not 8000 Hz
  eeconfig_options_t o = eeconfig->options;
  o.high_polling_rate_enabled = 1;
  o.poll_slower = 3;
  EECONFIG_WRITE(options, &o);
  s = run_link(600, 1000);
  CHECK(s.missed == 0 && s.khz == 1 && s.high_speed == 1,
        "r6 1000 Hz on a high-speed link, the host on time: %u missed (%u kHz)", s.missed,
        s.khz);
  o.poll_slower = 1;
  EECONFIG_WRITE(options, &o);
  s = run_link(600, 250);
  CHECK(s.missed == 0 && s.khz == 4, "r6 4000 Hz, the host on time: %u missed (%u kHz)",
        s.missed, s.khz);
  // Full speed: 1000 Hz whatever is saved
  fake_high_speed = false;
  s = run_link(600, 1000);
  CHECK(s.missed == 0 && s.khz == 1 && s.high_speed == 0,
        "r6 full speed: %u missed (%u kHz, high speed %u)", s.missed, s.khz, s.high_speed);
  fake_high_speed = true;
}

int main(void) {
  test_r6_two_repeat_keys();
  test_r6_profile_bits();
  test_r6_profiles_in_use();
  test_r6_pending_profile();
  test_r6_boot_key_flush();
  test_r6_usb_link();
  printf("%d checks, %d failed\n", checks, failures);
  return failures ? 1 : 0;
}
