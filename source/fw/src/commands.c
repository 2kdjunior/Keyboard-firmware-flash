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

#include "commands.h"

#include "advanced_keys.h"
#include "hardware/hardware.h"
#include "layout.h"
#include "matrix.h"
#include "metadata.h"
#include "rgb.h"
#include "soul.h"
#include "tusb.h"
#include "soul_lanes.h"
#include "usb_poll.h"
#include "wear_leveling.h"
#if defined(SOUL_BYTECH)
#include "soul_bytech.h"
#endif

// Helper macro to verify command parameters
#define COMMAND_VERIFY(cond)                                                   \
  if (!(cond)) {                                                               \
    success = false;                                                           \
    break;                                                                     \
  }

// Even address: the boot-entry reader treats an odd pointer as a Thumb
// function, and this table is data.
static const uint8_t keyboard_metadata[] __attribute__((aligned(2))) = {KEYBOARD_METADATA};

// `volatile` to prevent compiler optimizations
static volatile bool command_request_pending;
static volatile bool command_response_pending;
static uint8_t in_buf[RAW_HID_EP_SIZE];
static uint8_t out_buf[RAW_HID_EP_SIZE];

command_staged_buffer_t staged_buffer;

#if defined(BOARD_USB_HS)
// A new polling rate: the reply goes out, then the keyboard leaves the bus
// and comes back, so the PC reads the descriptors (the new bInterval) again.
// No reset: nothing counts as a failed start, the USB port stays the same,
// and keys keep being read the whole time.
#define COMMAND_RECONNECT_OFF_MS 30 // after the reply: let the PC take it
#define COMMAND_RECONNECT_ON_MS 130 // off the bus for 100 ms
// 1: the reply has not gone out yet; 2: it went out at command_reconnect_at
static uint8_t command_reconnect;
static uint32_t command_reconnect_at;

#if SOUL_TWO_LANES
void command_reconnect_usb(void) { command_reconnect = 1; }
#endif

static void command_reconnect_task(void) {
  if (command_reconnect == 1 && !command_response_pending) {
    command_reconnect = 2;
    command_reconnect_at = timer_read();
  }
  if (command_reconnect != 2)
    return;
  const uint32_t ms = timer_elapsed(command_reconnect_at);
  if (ms >= COMMAND_RECONNECT_ON_MS) {
    tud_connect();
    command_reconnect = 0;
  } else if (ms >= COMMAND_RECONNECT_OFF_MS)
    tud_disconnect();
}
#endif

ROOM_COLD static void command_reset_staged_buffer(void) {
  staged_buffer.staged_id = COMMAND_STAGED_NONE;
  staged_buffer.profile = 0;
  staged_buffer.offset = 0;
}

/**
 * @brief Write the advanced key staged in `staged_buffer`
 *
 * Caller must make sure that the staged advanced key is in a valid state.
 *
 * @return `true` if the write was successful
 */
ROOM_COLD static bool command_write_staged_advanced_key(void) {
  if (staged_buffer.staged_id != COMMAND_STAGED_ADVANCED_KEYS)
    return false;

  const uint8_t profile = staged_buffer.profile;
  const uint8_t key_index = staged_buffer.offset / sizeof(advanced_key_t);

  if (profile >= NUM_PROFILES || key_index >= NUM_ADVANCED_KEYS)
    return false;

  // An unknown type, or a key or layer that does not exist, is refused
  const advanced_key_t *ak = &staged_buffer.data.advanced_key;
  if (ak->type >= AK_TYPE_COUNT ||
#if defined(SOUL_NO_TRICKS)
      ak->type == AK_TYPE_DYNAMIC_KEYSTROKE || ak->type == AK_TYPE_MACRO ||
      ak->type == AK_TYPE_TAP_DANCE ||
#endif
      (ak->type != AK_TYPE_NONE &&
       (ak->layer >= NUM_LAYERS || ak->key >= NUM_KEYS)))
    return false;

  if (profile == eeconfig->current_profile)
    advanced_key_clear();

  const bool success = EECONFIG_WRITE_N(
      profiles[profile].advanced_keys[key_index],
      &staged_buffer.data.advanced_key, sizeof(advanced_key_t));

  if (profile == eeconfig->current_profile)
    layout_load_advanced_keys();

  return success;
}

/**
 * @brief Write the macro node staged in `staged_buffer`
 *
 * Caller must make sure that the staged macro node is in a valid state.
 *
 * @return `true` if the write was successful
 */
#if defined(SOUL_NO_TRICKS)
__attribute__((unused))
#endif
ROOM_COLD static bool command_write_staged_macro(void) {
  if (staged_buffer.staged_id != COMMAND_STAGED_MACROS)
    return false;

  const uint8_t profile = staged_buffer.profile;
  const uint8_t node_id = staged_buffer.offset / sizeof(macro_node_t);

  if (profile >= NUM_PROFILES || node_id >= NUM_MACRO_NODES)
    return false;

  if (profile == eeconfig->current_profile)
    advanced_key_clear();

  const bool success =
      EECONFIG_WRITE_N(profiles[profile].macros[node_id],
                       &staged_buffer.data.macro_node, sizeof(macro_node_t));

  if (profile == eeconfig->current_profile)
    layout_load_advanced_keys();

  return success;
}

/**
 * @brief Stage the staged protocol payload to be written at a later time to
 * prevent partial writes to the persistent configuration
 *
 * @return `true` if the stage was successful
 */
__attribute__((always_inline)) static inline bool
command_stage_write(const command_staged_write_t args) {
  const uint8_t staged_id = args.staged_id;
  const command_in_staged_profile_t *p = args.p;
  const uint32_t field_size = args.field_size;
  const uint32_t item_size = args.item_size;
  bool (*write_func)(void) = args.write_func;

  if (p->offset + p->len > field_size || p->len > M_ARRAY_SIZE(p->data) ||
      p->len == 0)
    goto fail;

  if (p->offset % item_size == 0) {
    // It is always safe to start staging at the beginning of an item.
    staged_buffer.staged_id = staged_id;
    staged_buffer.profile = p->profile;
    staged_buffer.offset = p->offset;
  }

  if (staged_id != staged_buffer.staged_id ||
      p->offset != staged_buffer.offset || p->profile != staged_buffer.profile)
    // Unexpected staged id, write offset, or profile mismatch.
    goto fail;

  for (uint32_t i = 0; i < p->len;) {
    const uint32_t current_item_offset = staged_buffer.offset % item_size;
    const uint32_t write_len =
        M_MIN(p->len - i, item_size - current_item_offset);

    memcpy(staged_buffer.raw_data + current_item_offset, p->data + i,
           write_len);

    if (p->len - i >= item_size - current_item_offset) {
      const bool success = write_func();
      if (!success)
        goto fail;
    }

    staged_buffer.offset += write_len;
    i += write_len;
  }

  return true;

fail:
  command_reset_staged_buffer();
  return false;
}

ROOM_COLD void command_init(void) {
  command_request_pending = false;
  command_response_pending = false;
  command_reset_staged_buffer();
}

bool command_enqueue(const uint8_t *buf, uint16_t len) {
  if (len != RAW_HID_EP_SIZE || command_request_pending ||
      command_response_pending)
    // Either `command_request_pending` or `command_response_pending` is set
    // means that there is already a command queued.
    return false;

  memcpy(in_buf, buf, RAW_HID_EP_SIZE);
  command_request_pending = true;

  return true;
}

// Settings writes that wait in the cache for an idle clean-up (a full log
// while playing, wear_leveling_busy: up to 30 s after the last key) go to
// the flash before the program restarts the keyboard
static inline void command_settings_flush(void) {
#if !defined(SOUL_LEAN)
  wear_leveling_task(true);
#endif
}

/**
 * @brief Process the queued command and write the response
 *
 * @return None
 */
ROOM_COLD static void command_process(void) {
  const command_in_buffer_t *in = (const command_in_buffer_t *)in_buf;
  command_out_buffer_t *out = (command_out_buffer_t *)out_buf;

#if defined(SOUL_BYTECH)
  // The BY vendor protocol's "enter update mode" (report 09, 7F AA 55, sum
  // 0xFF), as one raw HID packet: back to the BY updater, where the maker's
  // tool finds the board (include/soul_bytech.h)
  if (soul_by_is_enter_frame(in_buf, RAW_HID_EP_SIZE))
    board_enter_bootloader();
#endif

  // Every reply starts empty: a command that leaves a byte out, or is refused,
  // sends 0 there and not what the last reply had
  memset(out_buf, 0, sizeof(out_buf));
  bool success = true;
  switch (in->command_id) {
  case COMMAND_FIRMWARE_VERSION: {
    out->firmware_version = FIRMWARE_VERSION;
    break;
  }
  case COMMAND_REBOOT: {
    command_settings_flush();
    board_reset();
    break;
  }
  case COMMAND_BOOTLOADER: {
    command_settings_flush();
    board_enter_bootloader();
    break;
  }
  case COMMAND_FACTORY_RESET: {
    advanced_key_clear();
    success = eeconfig_reset();
#if defined(SOUL_SETTINGS_OFFSET)
    success &= soul_reset();
#endif
    layout_load_advanced_keys();
    break;
  }
  case COMMAND_RECALIBRATE: {
    matrix_recalibrate(true);
    break;
  }
  case COMMAND_ANALOG_INFO: {
    const command_in_analog_info_t *p = &in->analog_info;
    command_out_analog_info_t *o = out->analog_info;

    COMMAND_VERIFY(p->offset < NUM_KEYS);

    for (uint32_t i = 0;
         i < M_ARRAY_SIZE(out->analog_info) && i + p->offset < NUM_KEYS; i++) {
      o[i].adc_value = key_matrix[i + p->offset].adc_filtered;
      o[i].distance = key_matrix[i + p->offset].distance;
    }
    break;
  }
  case COMMAND_GET_CALIBRATION: {
    out->calibration = eeconfig->calibration;
    break;
  }
  case COMMAND_SET_CALIBRATION: {
    // A rest value past 12 bits or a bottom-out threshold under 100 counts
    // (or past 12 bits) is refused (eeconfig_calibration_ok)
    COMMAND_VERIFY(eeconfig_calibration_ok(&in->calibration));

    success = EECONFIG_WRITE(calibration, &in->calibration);
    break;
  }
  case COMMAND_GET_PROFILE: {
    out->current_profile = eeconfig->current_profile;
    break;
  }
  case COMMAND_GET_OPTIONS: {
    out->options = eeconfig->options;
    break;
  }
  case COMMAND_SET_OPTIONS: {
#if defined(BOARD_USB_HS)
    // A new polling rate is in the descriptors: the PC reads them again
    // once this reply is out (command_task)
    const eeconfig_options_t was = eeconfig->options;
#endif
    success = EECONFIG_WRITE(options, &in->options);
#if defined(BOARD_USB_HS)
    if (success && ((was.raw ^ eeconfig->options.raw) & USB_POLL_OPTION_BITS))
      command_reconnect = 1;
#endif
    break;
  }
  case COMMAND_RESET_PROFILE: {
    const command_in_reset_profile_t *p = &in->reset_profile;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);

    if (p->profile == eeconfig->current_profile)
      advanced_key_clear();
    success = eeconfig_reset_profile(p->profile);
#if defined(SOUL_SETTINGS_OFFSET)
    // The profile's Soul tables too (per-key settings, Lowest point mode,
    // Quick Stop, Multi-tap)
    success &= soul_profile_reset(p->profile);
#endif
    if (p->profile == eeconfig->current_profile)
      layout_load_advanced_keys();
    break;
  }
  case COMMAND_DUPLICATE_PROFILE: {
    const command_in_duplicate_profile_t *p = &in->duplicate_profile;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);
    COMMAND_VERIFY(p->src_profile < NUM_PROFILES);

    if (p->profile == eeconfig->current_profile)
      advanced_key_clear();
    success = EECONFIG_WRITE(profiles[p->profile],
                             &eeconfig->profiles[p->src_profile]);
#if defined(SOUL_SETTINGS_OFFSET)
    // The profile's Soul tables too (per-key settings, Lowest point mode,
    // Quick Stop, Multi-tap)
    success &= soul_profile_copy(p->src_profile, p->profile);
#endif
    if (p->profile == eeconfig->current_profile)
      layout_load_advanced_keys();
    break;
  }
  case COMMAND_GET_KEYMAP: {
    const command_in_keymap_t *p = &in->keymap;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);
    COMMAND_VERIFY(p->layer < NUM_LAYERS);
    COMMAND_VERIFY(p->offset < NUM_KEYS);

    memcpy(out->keymap,
           eeconfig->profiles[p->profile].keymap[p->layer] + p->offset,
           M_MIN(M_ARRAY_SIZE(out->keymap), (uint32_t)(NUM_KEYS - p->offset)) *
               sizeof(uint8_t));
    break;
  }
  case COMMAND_GET_METADATA: {
    const command_in_metadata_t *p = &in->metadata;

    COMMAND_VERIFY(p->offset < sizeof(keyboard_metadata));

    out->metadata.len = sizeof(keyboard_metadata) - p->offset;
    memcpy(out->metadata.metadata, &keyboard_metadata[p->offset],
           M_MIN(sizeof(out->metadata.metadata), out->metadata.len));
    break;
  }
  case COMMAND_GET_SERIAL: {
    board_serial(out->serial);
    break;
  }
  case COMMAND_SAVE_CALIBRATION_THRESHOLD: {
    uint16_t bottom_out_threshold[NUM_KEYS];

#if defined(MATRIX_BOTTOM_CAPTURE_MS)
    // (what "Check my keys" is only trying is not saved)
    matrix_bottom_capture(MATRIX_CAPTURE_STOP);
#endif
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      if (key_matrix[i].adc_bottom_out_value < key_matrix[i].adc_rest_value)
        bottom_out_threshold[i] = 0;
      else
        bottom_out_threshold[i] =
            key_matrix[i].adc_bottom_out_value - key_matrix[i].adc_rest_value;
    }
    success = EECONFIG_WRITE(bottom_out_threshold, bottom_out_threshold);
    break;
  }
    //--------------------------------------------------------------------+
    // Per-profile commands
    //--------------------------------------------------------------------+
  case COMMAND_SET_KEYMAP: {
    const command_in_keymap_t *p = &in->keymap;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);
    COMMAND_VERIFY(p->layer < NUM_LAYERS);
    COMMAND_VERIFY(p->offset < NUM_KEYS);
    COMMAND_VERIFY(p->len <= M_ARRAY_SIZE(p->keymap) &&
                   p->len <= NUM_KEYS - p->offset);

    success = EECONFIG_WRITE_N(profiles[p->profile].keymap[p->layer][p->offset],
                               p->keymap, sizeof(uint8_t) * p->len);
    break;
  }
  case COMMAND_GET_ACTUATION_MAP: {
    const command_in_actuation_map_t *p = &in->actuation_map;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);
    COMMAND_VERIFY(p->offset < NUM_KEYS);

    memcpy(out->actuation_map,
           eeconfig->profiles[p->profile].actuation_map + p->offset,
           M_MIN(M_ARRAY_SIZE(out->actuation_map),
                 (uint32_t)(NUM_KEYS - p->offset)) *
               sizeof(actuation_t));
    break;
  }
  case COMMAND_SET_ACTUATION_MAP: {
    const command_in_actuation_map_t *p = &in->actuation_map;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);
    COMMAND_VERIFY(p->offset < NUM_KEYS);
    COMMAND_VERIFY(p->len <= M_ARRAY_SIZE(p->actuation_map) &&
                   p->len <= NUM_KEYS - p->offset);

    // Actuation points clamped to 4-250, Continuous to 0/1
    // (eeconfig_actuation_fix)
    actuation_t actuation_map[M_ARRAY_SIZE(p->actuation_map)];
    memcpy(actuation_map, p->actuation_map, sizeof(actuation_t) * p->len);
    for (uint32_t i = 0; i < p->len; i++)
      eeconfig_actuation_fix(&actuation_map[i]);

    success = EECONFIG_WRITE_N(profiles[p->profile].actuation_map[p->offset],
                               actuation_map, sizeof(actuation_t) * p->len);
    break;
  }
  case COMMAND_GET_ADVANCED_KEYS: {
    const command_in_staged_profile_t *p = &in->staged_profile;
    const uint32_t advanced_keys_size =
        sizeof(eeconfig->profiles[p->profile].advanced_keys);

    COMMAND_VERIFY(p->profile < NUM_PROFILES);
    COMMAND_VERIFY(p->offset < advanced_keys_size);

    out->staged_profile.len = M_MIN(M_ARRAY_SIZE(out->staged_profile.data),
                                    advanced_keys_size - p->offset);
    memcpy(out->staged_profile.data,
           (const uint8_t *)eeconfig->profiles[p->profile].advanced_keys +
               p->offset,
           out->staged_profile.len);
    break;
  }
  case COMMAND_SET_ADVANCED_KEYS: {
    const command_in_staged_profile_t *p = &in->staged_profile;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);

    success = command_stage_write((command_staged_write_t){
        .staged_id = COMMAND_STAGED_ADVANCED_KEYS,
        .p = (command_in_staged_profile_t *)p,
        .field_size = sizeof(eeconfig->profiles[p->profile].advanced_keys),
        .item_size = sizeof(advanced_key_t),
        .write_func = command_write_staged_advanced_key,
    });
    break;
  }
#if !defined(SOUL_NO_TRICKS)
  case COMMAND_GET_MACROS: {
    const command_in_staged_profile_t *p = &in->staged_profile;
    const uint32_t macros_size = sizeof(eeconfig->profiles[p->profile].macros);

    COMMAND_VERIFY(p->profile < NUM_PROFILES);
    COMMAND_VERIFY(p->offset < macros_size);

    out->staged_profile.len =
        M_MIN(M_ARRAY_SIZE(out->staged_profile.data), macros_size - p->offset);
    memcpy(out->staged_profile.data,
           (const uint8_t *)eeconfig->profiles[p->profile].macros + p->offset,
           out->staged_profile.len);
    break;
  }
  case COMMAND_SET_MACROS: {
    const command_in_staged_profile_t *p = &in->staged_profile;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);

    success = command_stage_write((command_staged_write_t){
        .staged_id = COMMAND_STAGED_MACROS,
        .p = (command_in_staged_profile_t *)p,
        .field_size = sizeof(eeconfig->profiles[p->profile].macros),
        .item_size = sizeof(macro_node_t),
        .write_func = command_write_staged_macro,
    });
    break;
  }
#endif
  case COMMAND_GET_TICK_RATE: {
    const command_in_tick_rate_t *p = &in->tick_rate;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);

    out->tick_rate = eeconfig->profiles[p->profile].tick_rate;
    break;
  }
  case COMMAND_SET_TICK_RATE: {
    const command_in_tick_rate_t *p = &in->tick_rate;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);

    success = EECONFIG_WRITE(profiles[p->profile].tick_rate, &p->tick_rate);
    break;
  }
#if !defined(SOUL_NO_GAMEPAD)
  case COMMAND_GET_GAMEPAD_BUTTONS: {
    const command_in_gamepad_buttons_t *p = &in->gamepad_buttons;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);
    COMMAND_VERIFY(p->offset < NUM_KEYS);

    memcpy(out->gamepad_buttons,
           eeconfig->profiles[p->profile].gamepad_buttons + p->offset,
           M_MIN(M_ARRAY_SIZE(out->gamepad_buttons),
                 (uint32_t)(NUM_KEYS - p->offset)) *
               sizeof(uint8_t));
    break;
  }
  case COMMAND_SET_GAMEPAD_BUTTONS: {
    const command_in_gamepad_buttons_t *p = &in->gamepad_buttons;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);
    COMMAND_VERIFY(p->offset < NUM_KEYS);
    COMMAND_VERIFY(p->len <= M_ARRAY_SIZE(p->gamepad_buttons) &&
                   p->len <= NUM_KEYS - p->offset);
    // A button that does not exist is refused (it would be stored and read
    // back as garbage)
    bool buttons_ok = true;
    for (uint32_t i = 0; i < p->len; i++)
      buttons_ok &= p->gamepad_buttons[i] <= GP_BUTTON_RT;
    COMMAND_VERIFY(buttons_ok);

    success = EECONFIG_WRITE_N(profiles[p->profile].gamepad_buttons[p->offset],
                               p->gamepad_buttons, sizeof(uint8_t) * p->len);
    break;
  }
  case COMMAND_GET_GAMEPAD_OPTIONS: {
    const command_in_gamepad_options_t *p = &in->gamepad_options;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);

    out->gamepad_options = eeconfig->profiles[p->profile].gamepad_options;
    break;
  }
  case COMMAND_SET_GAMEPAD_OPTIONS: {
    const command_in_gamepad_options_t *p = &in->gamepad_options;

    COMMAND_VERIFY(p->profile < NUM_PROFILES);
    // The analog curve's points go left to right
    const uint8_t(*curve)[2] = p->gamepad_options.analog_curve;
    COMMAND_VERIFY(curve[0][0] <= curve[1][0] && curve[1][0] <= curve[2][0] &&
                   curve[2][0] <= curve[3][0]);

    success = EECONFIG_WRITE(profiles[p->profile].gamepad_options,
                             &p->gamepad_options);
    break;
  }
#endif
  case COMMAND_GET_IN_USE: {
    out_buf[1] = eeconfig->active_profiles;
    out_buf[2] = eeconfig->active_layers;
    break;
  }
  case COMMAND_SET_IN_USE: {
    success = layout_set_in_use(in_buf[1], in_buf[2]);
    break;
  }
#if defined(RGB_NUM_LEDS)
  case COMMAND_GET_RGB:
  case COMMAND_SET_RGB:
  case COMMAND_GET_RGB_KEY_COLORS:
  case COMMAND_SET_RGB_KEY_COLORS:
  case COMMAND_GET_RGB_CAPS:
  case COMMAND_SET_RGB_CAPS:
  case COMMAND_GET_RGB_WHITE_BALANCE:
  case COMMAND_SET_RGB_WHITE_BALANCE:
  case COMMAND_GET_RGB_LAYER:
  case COMMAND_SET_RGB_LAYER:
  case COMMAND_GET_RGB_IDLE:
  case COMMAND_SET_RGB_IDLE: {
    success = rgb_command(in_buf, out_buf);
    break;
  }
#endif
#if defined(BOARD_HAS_READ_MEMORY)
  case COMMAND_READ_MEMORY: {
    uint32_t addr;
    memcpy(&addr, &in_buf[1], 4);
    success = in_buf[5] <= RAW_HID_EP_SIZE - 1 &&
              board_read_memory(addr, in_buf[5], &out_buf[1]);
    break;
  }
#endif
#if defined(BOARD_HAS_BOOTLOADER_INSTALL)
  case COMMAND_STAGE_BOOTLOADER: {
    uint16_t offset;
    memcpy(&offset, &in_buf[1], 2);
    success = in_buf[3] <= RAW_HID_EP_SIZE - 4 &&
              board_stage_bootloader(offset, in_buf[3], &in_buf[4]);
    break;
  }
  case COMMAND_INSTALL_BOOTLOADER: {
    uint32_t len, crc;
    memcpy(&len, &in_buf[1], 4);
    memcpy(&crc, &in_buf[5], 4);
    success = memcmp(&in_buf[9], "BOOT", 4) == 0 &&
              board_install_bootloader(len, crc);
    break;
  }
#endif
  default: {
#if defined(SOUL_SETTINGS_OFFSET)
    bool handled;
    success = soul_command(in_buf, out_buf, &handled);
    if (handled)
      break;
#endif
    // Unknown command
    success = false;
    break;
  }
  }

  // Echo the command ID back to the host if successful
  out->command_id = success ? in->command_id : COMMAND_UNKNOWN;
}

// (A function of its own in every build, also where only the main loop calls it:
// the emulator checks play that loop one call at a time)
__attribute__((noinline)) void command_task(void) {
  if (command_request_pending) {
    command_process();
    command_request_pending = false;
    command_response_pending = true;
  }

  if (command_response_pending && tud_hid_n_ready(USB_ITF_RAW_HID) &&
      tud_hid_n_report(USB_ITF_RAW_HID, 0, out_buf, RAW_HID_EP_SIZE))
    // The command response has been sent, so clear the queue.
    command_response_pending = false;
#if defined(BOARD_USB_HS)
  command_reconnect_task();
#endif
}