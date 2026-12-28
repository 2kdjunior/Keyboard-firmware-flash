/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

#include "hid.h"

#include "commands.h"
#include "eeconfig.h"
#include "hardware/hardware.h"
#include "keycodes.h"
#include "matrix.h"
#if defined(SOUL_SETTINGS_OFFSET)
#include "soul.h"
#endif
#include "soul_lanes.h"
#include "tusb.h"
#include "usb_descriptors.h"

#if defined(SOUL_SETTINGS_OFFSET) && SOUL_STATS
#define HID_STATS(f) f
#else
#define HID_STATS(f)
#endif

// Track how many keys are currently in the 6KRO part of the report
static uint8_t num_6kro_keys;
static hid_nkro_kb_report_t kb_report;

static uint16_t system_report;
static uint16_t consumer_report;
static hid_mouse_report_t mouse_report;

// Keyboard LEDs set by the host
static uint8_t led_state;
// Repeat Key: the last key pressed and the modifiers held with it
static uint8_t last_keycode = KC_NO, last_modifiers;
// What Repeat Key and Grave Escape pressed, to release the same
static uint8_t repeat_keycode = KC_NO, repeat_modifiers;
static uint8_t grave_escape_keycode = KC_NO;

// HID modifier bits
#define HID_MOD_CTRL 0x11
#define HID_MOD_SHIFT 0x22
#define HID_MOD_GUI 0x88
#define HID_MOD_LEFT_SHIFT 0x02
#define HID_MOD_RIGHT_SHIFT 0x20

// Caps Word (QMK, this fork v1.5): letters get Shift and - becomes _ until a
// key that ends a word, or this long without a key press
#define CAPS_WORD_IDLE_MS 5000
static bool caps_word;
static uint32_t caps_word_time;
// The key Caps Word added Shift for; the Shift goes with it
static uint8_t caps_word_key = KC_NO;

static void hid_caps_word_unshift(void) {
  if (caps_word_key == KC_NO)
    return;
  kb_report.modifiers &= ~HID_MOD_LEFT_SHIFT;
  caps_word_key = KC_NO;
}

bool hid_caps_word_active(void) {
  return caps_word && timer_elapsed(caps_word_time) < CAPS_WORD_IDLE_MS;
}

void hid_caps_word_toggle(void) {
  caps_word = !hid_caps_word_active();
  caps_word_time = timer_read();
  if (!caps_word)
    hid_caps_word_unshift();
}

/**
 * @brief Caps Word's part of a key press, before the key goes in the report
 *
 * @param keycode Keycode (before the Mac mode swap)
 *
 * @return None
 */
static void hid_caps_word_press(uint8_t keycode) {
  if (!hid_caps_word_active()) {
    caps_word = false;
    // Both Shifts together turn it on (option)
    if (eeconfig->options.caps_word_both_shifts &&
        ((keycode == KC_LEFT_SHIFT &&
          (kb_report.modifiers & HID_MOD_RIGHT_SHIFT)) ||
         (keycode == KC_RIGHT_SHIFT &&
          (kb_report.modifiers & HID_MOD_LEFT_SHIFT)))) {
      caps_word = true;
      caps_word_time = timer_read();
    }
    return;
  }

  caps_word_time = timer_read();
  // A letter's Shift does not carry over to the next key
  hid_caps_word_unshift();
  switch (keycode) {
  case KC_A ... KC_Z:
  case KC_MINUS:
    if (!(kb_report.modifiers & HID_MOD_SHIFT)) {
      kb_report.modifiers |= HID_MOD_LEFT_SHIFT;
      caps_word_key = keycode;
    }
    break;
  case KC_1 ... KC_0:
  case KC_BACKSPACE:
  case KC_DELETE:
  case KC_LEFT_SHIFT:
  case KC_RIGHT_SHIFT:
  case KC_RIGHT_ALT:
    // Part of the word
    break;
  default:
    // Anything else ends it
    caps_word = false;
    break;
  }
}

bool hid_shift_held(void) { return kb_report.modifiers & HID_MOD_SHIFT; }

/**
 * @brief Swap Alt and GUI in Mac mode
 *
 * @param keycode Keycode
 *
 * @return Keycode to use
 */
static uint8_t hid_mac_swap(uint8_t keycode) {
#if defined(SOUL_LEAN)
  const bool mac = eeconfig->options.mac_mode_enabled;
#else
  static bool mac;
  if (eeconfig->options.mac_mode_enabled != mac) {
    // Mac mode changed, perhaps with Alt or GUI held: what is held becomes
    // what it is now, so its release takes out the right bit (2.10: the
    // release took out the other one and Alt or GUI stayed down)
    mac = eeconfig->options.mac_mode_enabled;
    const uint8_t m = kb_report.modifiers;
    kb_report.modifiers =
        (uint8_t)((m & 0x33) | (m & 0x44) << 1 | (m & 0x88) >> 1);
    if (eeconfig->options.gui_lock_enabled)
      kb_report.modifiers &= (uint8_t)~HID_MOD_GUI;
  }
#endif
  if (!mac)
    return keycode;
  switch (keycode) {
  case KC_LEFT_ALT:
    return KC_LEFT_GUI;
  case KC_LEFT_GUI:
    return KC_LEFT_ALT;
  case KC_RIGHT_ALT:
    return KC_RIGHT_GUI;
  case KC_RIGHT_GUI:
    return KC_RIGHT_ALT;
  default:
    return keycode;
  }
}

#if !defined(HID_DISABLED)
// The keyboard report never waits for the host (a wait stopped the key scan
// for up to 1 ms whenever two changes fell in one USB frame). While the
// endpoint still holds the last report, changes pile up and the next report
// goes as soon as the host has taken it. So that no press or release is lost
// in between (a key pressed and let go within one poll), the next report
// shows every key that changed since the last one in its first new state
// (pressed if it was up, up if it was pressed); if that is not the state now,
// one more report follows. Bytes compared: the modifiers and the key bitmap;
// the 6-key list, which only a BIOS reads, follows them (hid_kb_list).
#define HID_KB_BITS_BYTES (1 + NUM_NKRO_BYTES)
// The boot protocol's keyboard report. A board short of flash can leave the
// 8-byte boot report out (HID_BOOT_REPORT 0, 32 bytes): the full report then
// goes in boot protocol too, as before 2.10.
#if !defined(HID_BOOT_REPORT)
#define HID_BOOT_REPORT 1
#endif
#define HID_KB_BOOT_REPORT_LEN 8
_Static_assert(offsetof(hid_nkro_kb_report_t, bitmap) == HID_KB_BOOT_REPORT_LEN,
               "the boot report is the start of the NKRO report");

// (the 6-key list and the two lanes, a handful of words each: built for size
// they cost about the same)
#if defined(__arm__)
#define LANE_SMALL __attribute__((noinline, optimize("Os")))
#else
#define LANE_SMALL
#endif

#if HID_BOOT_REPORT
// Set only by the host's SET_PROTOCOL(boot) to the keyboard interface.
// TinyUSB's own protocol byte reads 0 (boot) before the interface is opened,
// so the short report needs both.
static bool kb_boot_protocol;

/**
 * @brief The 6-key list of a boot report, made from the report's own key
 * bitmap (r9; it was always the list as it is now: a tap that began and ended
 * while the last report waited for the host was in the bitmap, but never
 * reached a host in boot protocol)
 *
 * The taps that are over already, then the keys of the list now that the
 * report has down, in their order. A key a 7th one pushed out of the list
 * stays out.
 *
 * @param next The next report: its bitmap is ready, its list the one now
 *
 * @return The boot report's length
 */
LANE_SMALL static uint16_t hid_kb_list(hid_nkro_kb_report_t *next) {
  uint32_t n = 0;
  for (uint32_t kc = 0; kc < NUM_NKRO_BYTES * 8 && n < 6; kc++)
    if ((next->bitmap[kc / 8] & ~kb_report.bitmap[kc / 8]) >> (kc & 7) & 1)
      next->keycodes[n++] = (uint8_t)kc;
  for (uint32_t i = 0; i < 6 && n < 6; i++) {
    const uint8_t kc = kb_report.keycodes[i];
    if (next->bitmap[kc / 8] >> (kc & 7) & 1)
      next->keycodes[n++] = kc;
  }
  while (n < 6)
    next->keycodes[n++] = 0;
  return HID_KB_BOOT_REPORT_LEN;
}

void tud_hid_set_protocol_cb(uint8_t instance, uint8_t protocol) {
  if (instance == USB_ITF_KEYBOARD)
    kb_boot_protocol = protocol == HID_PROTOCOL_BOOT;
}
#endif

#if SOUL_TWO_LANES
//--------------------------------------------------------------------+
// Two keyboard lanes (include/soul_lanes.h). The same bookkeeping as below,
// for one or two keyboards: a word for the modifiers, then the key bitmap in
// words. `kb_sent`, `kb_seen` and `kb_flips` are one table for the whole
// keyboard; `lane2_own` says which keys go out on lane 2 now, and each lane's
// report has its own keys only. With no second keyboard on USB, lane 1 has
// every key and sends what the single keyboard below sends.
//
// Every key goes out on lane 1 until the PC has taken a report from lane 2
// (all keys up, sent for that). From then on a key of `lane2_keys` moves to
// lane 2 once it is up and the PC knows it. When the PC stops taking lane 2's
// report, in boot protocol and while suspended, all of them move back at
// once, wherever they were (hid_lane2_drop).
//--------------------------------------------------------------------+
#define KB_WORDS (1 + NUM_NKRO_BYTES / 4)
_Static_assert(NUM_NKRO_BYTES % 4 == 0, "the key bitmap in words");

// Lane 2's keys, a bit per HID keycode (modifiers first: lane 1 only). The
// keys of a hand take turns along each row, with A and W on lane 1, S and D
// on lane 2: only W + A and S + D share a lane (four keys that all go
// together can't be split better over two). From keycode 40 on: the odd ones,
// and Space.
static const uint32_t lane2_keys[KB_WORDS] = {
    0, 0xA1D5A5E0, 0xAAAABAAA, 0xAAAAAAAA, 0xAAAAAAAA, 0xAAAAAAAA};
uint8_t hid_lane2_state, hid_lane2_drops;

// What the PC was last handed: keys, and the BIOS's 6-key list
static uint32_t kb_sent[KB_WORDS];
static uint8_t kb_sent_list[6];
// The keys at the last look, and those that changed at least once since
// `kb_sent`
static uint32_t kb_seen[KB_WORDS], kb_flips[KB_WORDS];
static uint32_t lane2_own[KB_WORDS];
// What lane 2's endpoint was last given, and what the PC last took from it
static uint32_t lane2_sent[KB_WORDS], lane2_host[KB_WORDS];
static uint32_t lane2_since; // when it was given that
// Lane 1's report in the endpoint changes a modifier
static bool lane1_modifiers;
static uint8_t kb_pending; // reports waiting: bit 0 lane 1, bit 1 lane 2

static void hid_kb_now(uint32_t *now) {
  now[0] = kb_report.modifiers;
  memcpy(&now[1], kb_report.bitmap, NUM_NKRO_BYTES);
}

static bool hid_kb_boot(void) {
#if HID_BOOT_REPORT
  return kb_boot_protocol &&
         tud_hid_n_get_protocol(USB_ITF_KEYBOARD) == HID_PROTOCOL_BOOT;
#else
  return false;
#endif
}

// Lane 2 may carry keys: a PC past its BIOS, awake, and that keeps taking it
LANE_SMALL static bool hid_lane2_allowed(void) {
  return !tud_suspended() && !hid_kb_boot() &&
         hid_lane2_drops < SOUL_LANE2_DROPS;
}

static void hid_kb_pending(void) {
  // The BIOS list names every key: with lane 2 in use nobody reads it
  uint8_t p = hid_lane2_state != LANE2_USED &&
              memcmp(kb_sent_list, kb_report.keycodes, sizeof(kb_sent_list));
  for (uint32_t i = 0; i < KB_WORDS; i++) {
    if (kb_flips[i] & ~lane2_own[i])
      p |= 1;
    if (kb_flips[i] & lane2_own[i])
      p |= 2;
  }
  kb_pending = p;
}

/**
 * @brief Lane 2 is not in use any more: its keys go out on lane 1
 *
 * A key the PC may have down from lane 2, or has yet to hear of, starts over
 * there: pressed first (for the PC a repeat, if it had it down), then its
 * state now. So a press is not lost and a key let go meanwhile does not
 * stick, whether the PC takes lane 2's last report or not.
 */
LANE_SMALL static void hid_lane2_drop(void) {
  hid_lane2_state = LANE2_PROBE;
  for (uint32_t i = 0; i < KB_WORDS; i++) {
    const uint32_t own = lane2_own[i];
    kb_flips[i] |= own & (lane2_host[i] | kb_sent[i] | kb_seen[i]);
    kb_sent[i] &= ~own;
    lane2_own[i] = 0;
  }
  hid_kb_pending();
}

// Every main-loop pass and report: may lane 2 stay in use?
LANE_SMALL static void hid_lane2_check(void) {
  if (hid_lane2_state != LANE2_USED)
    return;
  if (!hid_lane2_allowed())
    hid_lane2_drop();
  else if (!tud_hid_n_ready(USB_HID_LANE2) &&
           timer_elapsed(lane2_since) > SOUL_LANE2_LATE_MS &&
           tud_hid_n_ready(USB_ITF_KEYBOARD)) {
    hid_lane2_drops++;
    hid_lane2_drop();
  }
}

/**
 * @brief The PC took lane 2's report
 */
LANE_SMALL static void hid_lane2_taken(void) {
  uint32_t down = 0;
  for (uint32_t i = 0; i < KB_WORDS; i++) {
    down |= lane2_sent[i];
    // Not in use: a key that went up there and that lane 1 has down now went
    // up for the PC too. Lane 1 says it again.
    if (hid_lane2_state == LANE2_PROBE)
      kb_flips[i] |= lane2_host[i] & ~lane2_sent[i] & kb_sent[i];
    lane2_host[i] = lane2_sent[i];
  }
  // It takes them, and all of lane 2's keys are up for the PC
  if (!down && hid_lane2_state == LANE2_PROBE && hid_lane2_allowed())
    hid_lane2_state = LANE2_USED;
  hid_kb_pending();
}

/**
 * @brief Take note of the keyboard report as it is now
 */
static void hid_kb_observe(void) {
  uint32_t now[KB_WORDS];
  hid_kb_now(now);
  hid_lane2_check();
  // Lane 2 gets its keys that are up, and that the PC knows are up (lane 1's
  // last report is taken: a new press on lane 2 can't overtake an old release
  // on lane 1)
  if (hid_lane2_state == LANE2_USED && tud_hid_n_ready(USB_ITF_KEYBOARD))
    for (uint32_t i = 0; i < KB_WORDS; i++)
      lane2_own[i] |=
          lane2_keys[i] & ~(kb_sent[i] | kb_flips[i] | kb_seen[i]);
  // (a host that is not listening: what happens meanwhile is not played back
  // later, only the state when it is back counts)
  const bool deaf = !tud_mounted() || tud_suspended();
  for (uint32_t i = 0; i < KB_WORDS; i++) {
    kb_flips[i] =
        deaf ? kb_sent[i] ^ now[i] : kb_flips[i] | (now[i] ^ kb_seen[i]);
    kb_seen[i] = now[i];
  }
  hid_kb_pending();
}

/**
 * @brief Hand a lane's next report to USB if its endpoint is free
 *
 * @param lane 0, or 1 for lane 2
 */
LANE_SMALL static void hid_send_lane(uint32_t lane) {
  const uint8_t instance = lane ? USB_HID_LANE2 : USB_ITF_KEYBOARD;
  const bool changed = kb_pending & (1u << lane);
  // (the try-out sends the same report again: no key changes)
  bool send = changed || soul_lanes_trying;
  if (lane && hid_lane2_state == LANE2_PROBE) {
    // All keys up: does the PC take it? And whatever it has down from lane 2
    // is on lane 1 now.
    send = hid_lane2_allowed();
    for (uint32_t i = 0; i < KB_WORDS; i++)
      send |= lane2_host[i] != 0;
  }
  if (!send || !tud_hid_n_ready(instance))
    return;
  // Shift and a letter pressed together: the PC gets Shift first
  if (lane && (kb_flips[0] ||
               (lane1_modifiers && !tud_hid_n_ready(USB_ITF_KEYBOARD))))
    return;

  uint32_t now[KB_WORDS], next[KB_WORDS];
  hid_kb_now(now);
  for (uint32_t i = 0; i < KB_WORDS; i++)
    next[i] = (kb_sent[i] ^ kb_flips[i]) &
              (lane ? lane2_own[i] : ~lane2_own[i]);
  hid_nkro_kb_report_t report = {.modifiers = (uint8_t)next[0]};
  memcpy(report.bitmap, &next[1], NUM_NKRO_BYTES);
  uint16_t len = sizeof(report);
  if (!lane) {
    memcpy(report.keycodes, kb_report.keycodes, sizeof(report.keycodes));
    // (the boot protocol's 8 bytes: see below)
#if HID_BOOT_REPORT
    if (hid_kb_boot())
      len = hid_kb_list(&report);
#endif
    if (changed)
      HID_STATS(soul_stats_kb_arm());
  }
  if (!tud_hid_n_report(instance, 0, &report, len))
    return;
  if (lane) {
    memcpy(lane2_sent, next, sizeof(lane2_sent));
    lane2_since = timer_read();
    if (changed)
      HID_STATS(soul_stats_kb_handed());
  } else {
    lane1_modifiers = next[0] != kb_sent[0];
    memcpy(kb_sent_list, report.keycodes, sizeof(kb_sent_list));
    if (changed)
      HID_STATS(soul_stats_kb_loaded());
  }
  // What still differs from now goes in the lane's next report
  for (uint32_t i = 0; i < KB_WORDS; i++) {
    const uint32_t own = lane ? lane2_own[i] : ~lane2_own[i];
    kb_sent[i] = (kb_sent[i] & ~own) | next[i];
    kb_flips[i] = (kb_flips[i] & ~own) | ((next[i] ^ now[i]) & own);
    kb_seen[i] = (kb_seen[i] & ~own) | (now[i] & own);
  }
  hid_kb_pending();
}

static void hid_send_keyboard_report(void) {
  hid_send_lane(0);
  if (hid_lane2_state != LANE2_NONE)
    hid_send_lane(1);
}
#else
// The report the host was last handed
static hid_nkro_kb_report_t kb_sent;
// Modifiers + bitmap at the last look, and the bits that changed at least
// once since `kb_sent`
static uint8_t kb_seen[HID_KB_BITS_BYTES];
static uint8_t kb_flips[HID_KB_BITS_BYTES];
// A report is waiting for the endpoint
static bool kb_pending;

static void hid_kb_bits(const hid_nkro_kb_report_t *r, uint8_t *bits) {
  bits[0] = r->modifiers;
  memcpy(&bits[1], r->bitmap, NUM_NKRO_BYTES);
}

/**
 * @brief Take note of the keyboard report as it is now
 */
static void hid_kb_observe(void) {
  uint8_t now[HID_KB_BITS_BYTES], sent[HID_KB_BITS_BYTES];
  hid_kb_bits(&kb_report, now);
  if (!tud_mounted() || tud_suspended()) {
    // The host is not listening: what happens meanwhile is not played back
    // later, only the state when it is back counts
    hid_kb_bits(&kb_sent, sent);
    for (uint32_t i = 0; i < HID_KB_BITS_BYTES; i++)
      kb_flips[i] = sent[i] ^ now[i];
  } else
    for (uint32_t i = 0; i < HID_KB_BITS_BYTES; i++)
      kb_flips[i] |= now[i] ^ kb_seen[i];
  memcpy(kb_seen, now, sizeof(now));
  for (uint32_t i = 0; i < HID_KB_BITS_BYTES; i++)
    if (kb_flips[i]) {
      kb_pending = true;
      return;
    }
  // Nothing changed since the last report except perhaps the BIOS list
  kb_pending = memcmp(kb_sent.keycodes, kb_report.keycodes,
                      sizeof(kb_report.keycodes)) != 0;
}

/**
 * @brief Hand the next keyboard report to USB if the endpoint is free
 *
 * @return None
 */
static void hid_send_keyboard_report(void) {
  if (!kb_pending || !tud_hid_n_ready(USB_ITF_KEYBOARD))
    return;

  uint8_t bits[HID_KB_BITS_BYTES];
  hid_kb_bits(&kb_sent, bits);
  for (uint32_t i = 0; i < HID_KB_BITS_BYTES; i++)
    bits[i] ^= kb_flips[i];
  hid_nkro_kb_report_t next = kb_report;
  next.modifiers = bits[0];
  memcpy(next.bitmap, &bits[1], NUM_NKRO_BYTES);
  // A host in boot protocol (BIOS set-up, a BitLocker PIN, some KVMs) takes
  // the 8-byte boot report: modifiers, reserved and the 6-key list, which
  // are the first 8 bytes of ours. Some boot-time USB stacks drop a longer
  // packet as an error, and the keyboard would not type there.
#if HID_BOOT_REPORT
  const uint16_t len =
      kb_boot_protocol &&
              tud_hid_n_get_protocol(USB_ITF_KEYBOARD) == HID_PROTOCOL_BOOT
          ? hid_kb_list(&next)
          : sizeof(next);
#else
  const uint16_t len = sizeof(next);
#endif
  // (the host wait starts now: the endpoint's interrupt can come before
  // tud_hid_n_report returns)
  HID_STATS(soul_stats_kb_arm());
  if (!tud_hid_n_report(USB_ITF_KEYBOARD, 0, &next, len))
    return;
  kb_sent = next;
  HID_STATS(soul_stats_kb_loaded());

  // What still differs from now goes in the next report
  uint8_t now[HID_KB_BITS_BYTES];
  hid_kb_bits(&kb_report, now);
  kb_pending = false;
  for (uint32_t i = 0; i < HID_KB_BITS_BYTES; i++) {
    kb_flips[i] = bits[i] ^ now[i];
    kb_pending |= kb_flips[i] != 0;
  }
  memcpy(kb_seen, now, sizeof(now));
}
#endif // SOUL_TWO_LANES
#endif

/**
 * @brief Find the next available report and send it
 *
 * @param starting_report_id The report ID to start searching from
 *
 * @return None
 */
static void hid_send_hid_report(uint8_t starting_report_id) {
  static uint16_t prev_system_report = 0;
  static uint16_t prev_consumer_report = 0;
  static hid_mouse_report_t prev_mouse_report = {0};

  for (uint8_t report_id = starting_report_id; report_id < REPORT_ID_COUNT;
       report_id++) {
    switch (report_id) {
    case REPORT_ID_SYSTEM_CONTROL:
      if (system_report == prev_system_report)
        // Don't send the report if it hasn't changed
        break;
      prev_system_report = system_report;
      tud_hid_n_report(USB_ITF_HID, report_id, &system_report,
                       sizeof(system_report));
      return;

    case REPORT_ID_CONSUMER_CONTROL:
      if (consumer_report == prev_consumer_report)
        // Don't send the report if it hasn't changed
        break;
      prev_consumer_report = consumer_report;
      tud_hid_n_report(USB_ITF_HID, report_id, &consumer_report,
                       sizeof(consumer_report));
      return;

    case REPORT_ID_MOUSE:
      if (memcmp(&prev_mouse_report, &mouse_report,
                 sizeof(prev_mouse_report)) == 0)
        // Don't send the report if it hasn't changed
        break;
      prev_mouse_report = mouse_report;
      tud_hid_n_report(USB_ITF_HID, report_id, &mouse_report,
                       sizeof(mouse_report));
      return;

    default:
      break;
    }
  }
}

void hid_init(void) {}

void hid_keycode_add(uint8_t keycode) {
  hid_caps_word_press(keycode);
  keycode = hid_mac_swap(keycode);
  const uint16_t hid_code = keycode_to_hid[keycode];

  if (!hid_code)
    // No HID code for this keycode
    return;

  bool found = false;
  switch (keycode) {
  case KEYBOARD_KEYCODE_RANGE:
    for (uint32_t i = 0; i < num_6kro_keys; i++) {
      if (kb_report.keycodes[i] == hid_code) {
        found = true;
        break;
      }
    }

    if (!found) {
      if (num_6kro_keys == 6) {
        if (eeconfig->options.nkro_disabled)
          // 6KRO mode: a 7th key is ignored, like on a 6KRO keyboard
          break;
        // If the 6KRO report is full, remove the oldest key
        for (uint32_t i = 0; i < 5; i++)
          kb_report.keycodes[i] = kb_report.keycodes[i + 1];
        num_6kro_keys--;
      }
      kb_report.keycodes[num_6kro_keys++] = hid_code;
    }
    // The host reads only the bitmap (the descriptor declares the 6-key list
    // as padding; it is for the BIOS boot protocol), so in 6KRO mode the
    // bitmap holds just the keys that made it into the 6-key list
    kb_report.bitmap[hid_code / 8] |= 1 << (hid_code & 7);
    last_keycode = keycode;
    last_modifiers = kb_report.modifiers;
    break;

  case MODIFIER_KEYCODE_RANGE:
    if (eeconfig->options.gui_lock_enabled &
        ((keycode == KC_LEFT_GUI) | (keycode == KC_RIGHT_GUI)))
      // Win lock
      break;
    kb_report.modifiers |= hid_code;
    break;

  case SYSTEM_KEYCODE_RANGE:
    system_report = hid_code;
    break;

  case CONSUMER_KEYCODE_RANGE:
    consumer_report = hid_code;
    break;

  case MOUSE_KEYCODE_RANGE:
    mouse_report.buttons |= hid_code;
    break;

  default:
    break;
  }
}

void hid_keycode_remove(uint8_t keycode) {
  if (keycode == caps_word_key)
    hid_caps_word_unshift();
  keycode = hid_mac_swap(keycode);
  const uint16_t hid_code = keycode_to_hid[keycode];

  if (!hid_code)
    // No HID code for this keycode
    return;

  switch (keycode) {
  case KEYBOARD_KEYCODE_RANGE:
    for (uint32_t i = 0; i < num_6kro_keys; i++) {
      if (kb_report.keycodes[i] == hid_code) {
        memmove(kb_report.keycodes + i, kb_report.keycodes + i + 1,
                sizeof(uint8_t) * (num_6kro_keys - i - 1));
        num_6kro_keys--;
        // Clear the freed slot, or the BIOS (boot protocol) sees a stale key
        kb_report.keycodes[num_6kro_keys] = 0;
        break;
      }
    }
    kb_report.bitmap[hid_code / 8] &= ~(1 << (hid_code & 7));
    break;

  case MODIFIER_KEYCODE_RANGE:
    kb_report.modifiers &= ~hid_code;
    break;

  case SYSTEM_KEYCODE_RANGE:
    if (system_report == hid_code)
      // Only remove the system report if it matches the one we're trying to
      system_report = 0;
    break;

  case CONSUMER_KEYCODE_RANGE:
    if (consumer_report == hid_code)
      // Only remove the consumer report if it matches the one we're trying to
      consumer_report = 0;
    break;

  case MOUSE_KEYCODE_RANGE:
    mouse_report.buttons &= ~hid_code;
    break;

  default:
    break;
  }
}

void hid_grave_escape_press(void) {
  // A second Grave Escape key: let go of what the first one sent, or its
  // keycode is forgotten and stays down (r6)
  if (grave_escape_keycode != KC_NO)
    hid_keycode_remove(grave_escape_keycode);
  const uint8_t mods = kb_report.modifiers;
  grave_escape_keycode =
      (mods & (HID_MOD_SHIFT | HID_MOD_GUI)) && !(mods & HID_MOD_CTRL)
          ? KC_GRAVE
          : KC_ESCAPE;
  hid_keycode_add(grave_escape_keycode);
}

void hid_grave_escape_release(void) {
  hid_keycode_remove(grave_escape_keycode);
  grave_escape_keycode = KC_NO;
}

void hid_repeat_press(void) {
  // A second Repeat key: end the first one's press, or it stays down (r6)
  hid_repeat_release();
  if (last_keycode == KC_NO)
    return;
  // Add the modifiers that were held with the key and are not held now. They
  // are report bits already (after Mac mode and Win lock), so set them
  // directly rather than through hid_keycode_add.
  repeat_modifiers = last_modifiers & ~kb_report.modifiers;
  kb_report.modifiers |= repeat_modifiers;
  repeat_keycode = last_keycode;
  hid_keycode_add(repeat_keycode);
}

void hid_repeat_release(void) {
  if (repeat_keycode == KC_NO)
    return;
  hid_keycode_remove(repeat_keycode);
  kb_report.modifiers &= ~repeat_modifiers;
  repeat_keycode = KC_NO;
  repeat_modifiers = 0;
}

uint8_t hid_get_led_state(void) { return led_state; }

#if !defined(HID_DISABLED)
// Remote wakeup: only for a deliberate press (a key pressed at least this
// far, and past its own actuation point), and at most this often. With keys
// set to fire at 0.1 mm a bump of the desk no longer wakes the PC.
#define HID_WAKE_MIN_DISTANCE 64
#define HID_WAKE_INTERVAL_MS 500

// Other reports (system, consumer, mouse) changed while their endpoint was
// busy
static bool hid_pending;

/**
 * @brief Whether a key is pressed deep enough to wake the host
 */
static bool hid_wake_press(void) {
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    const uint8_t d = key_matrix[i].distance;
    if (key_matrix[i].is_pressed && d >= HID_WAKE_MIN_DISTANCE &&
        d >= CURRENT_PROFILE.actuation_map[i].actuation_point)
      return true;
  }
  return false;
}
#endif

void hid_send_reports(void) {
#if !defined(HID_DISABLED)
  static uint32_t last_wake;
  static bool woke_once;

  if (tud_suspended()) {
    if (hid_wake_press() &&
        (!woke_once || timer_elapsed(last_wake) >= HID_WAKE_INTERVAL_MS)) {
      // Wake up the host
      tud_remote_wakeup();
      last_wake = timer_read();
      woke_once = true;
    }
  }

  hid_kb_observe();
  HID_STATS(if (kb_pending) soul_stats_kb_waiting());
  hid_send_keyboard_report();

  hid_pending = true;
  if (tud_hid_n_ready(USB_ITF_HID)) {
    hid_pending = false;
    // Start from the first report ID
    hid_send_hid_report(REPORT_ID_SYSTEM_CONTROL);
  }
#endif
}

bool hid_report_waiting(void) {
#if !defined(HID_DISABLED) && SOUL_TWO_LANES
  return kb_pending || soul_lanes_trying;
#elif !defined(HID_DISABLED)
  return kb_pending;
#else
  return false;
#endif
}

void hid_task(void) {
#if !defined(HID_DISABLED)
  // Backstop for the completion callback (a report that waited out a
  // suspend or a reset of the bus)
#if SOUL_TWO_LANES
  soul_lanes_task();
  hid_lane2_check();
  if (kb_pending || soul_lanes_trying || hid_lane2_state == LANE2_PROBE)
#else
  if (kb_pending)
#endif
    hid_send_keyboard_report();
  if (hid_pending && tud_hid_n_ready(USB_ITF_HID)) {
    hid_pending = false;
    hid_send_hid_report(REPORT_ID_SYSTEM_CONTROL);
  }
#endif
}

//--------------------------------------------------------------------+
// TinyUSB Callbacks
//--------------------------------------------------------------------+

uint16_t tud_hid_get_report_cb(uint8_t instance, uint8_t report_id,
                               hid_report_type_t report_type, uint8_t *buffer,
                               uint16_t reqlen) {
  return 0;
}

void tud_hid_set_report_cb(uint8_t instance, uint8_t report_id,
                           hid_report_type_t report_type, const uint8_t *buffer,
                           uint16_t bufsize) {
  if (instance == USB_ITF_RAW_HID && report_id == 0 &&
      report_type == HID_REPORT_TYPE_OUTPUT)
    command_enqueue(buffer, bufsize);
  else if (instance == USB_ITF_KEYBOARD &&
           report_type == HID_REPORT_TYPE_OUTPUT && bufsize >= 1)
    // The keyboard report has no report ID: one byte of LED bits
    led_state = buffer[0];
}

#if !defined(HID_DISABLED)
/**
 * @brief The host has configured the keyboard: after a plug-in, an unplug, a
 * bus reset or a hub glitch (TinyUSB reports no unmount for a bus reset, but
 * the host always configures the keyboard again). Either way it has forgotten
 * every key: what it was sent no longer counts, so keys still held go out
 * again in the first report (2.10: a key held through a bus reset was never
 * sent again until it was pressed again)
 */
ROOM_COLD void tud_mount_cb(void) {
#if SOUL_TWO_LANES
  memset(kb_sent_list, 0, sizeof(kb_sent_list));
  memset(lane2_own, 0, sizeof(lane2_own));
  memset(lane2_sent, 0, sizeof(lane2_sent));
  memset(lane2_host, 0, sizeof(lane2_host));
  // The PC set up the second keyboard too: its endpoint is there
  hid_lane2_state = tud_hid_n_ready(USB_HID_LANE2) ? LANE2_PROBE : LANE2_NONE;
  hid_lane2_drops = 0;
#endif
  memset(&kb_sent, 0, sizeof(kb_sent));
  memset(kb_seen, 0, sizeof(kb_seen));
  memset(kb_flips, 0, sizeof(kb_flips));
  // Every key held now differs from nothing: the next report has them all
  hid_kb_observe();
}
#endif

void tud_hid_report_complete_cb(uint8_t instance, const uint8_t *report,
                                uint16_t len) {
#if !defined(HID_DISABLED)
  if (instance == USB_ITF_KEYBOARD) {
    HID_STATS(soul_stats_kb_taken());
    // The host has the last report: the next one goes at once
    hid_send_keyboard_report();
#if SOUL_TWO_LANES
  } else if (instance == USB_HID_LANE2) {
    hid_lane2_taken();
    hid_send_keyboard_report();
#endif
  } else if (instance == USB_ITF_HID) {
    // Start from the next report ID, or from the first when one changed
    // while the endpoint was busy
    if (hid_pending) {
      hid_pending = false;
      hid_send_hid_report(REPORT_ID_SYSTEM_CONTROL);
    } else
      hid_send_hid_report(report[0] + 1);
  }
#endif
}
