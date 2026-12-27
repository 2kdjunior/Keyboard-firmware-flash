/*
 * The keys PC test's pretend keyboard (keys_fake.h): what the firmware asks
 * of the board, the flash and TinyUSB.
 */
#include "keys_fake.h"
#include "common.h"
#include "eeconfig.h"
#include "hardware/hardware.h"
#include "matrix.h"
#include "soul.h"
#include "soul_lanes.h"
#include "tusb.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

uint32_t fake_us = 100000000u;
int fake_boots;
bool fake_busy;
bool fake_high_speed = true;
uint8_t fake_kb[64], fake_host_kb[64], fake_raw[64];
uint16_t fake_kb_len;
bool fake_kb_instant = true;
bool fake_irq_stamp = true;
static bool kb_done; // taken, the callback not run yet

uint32_t timer_read(void) { return fake_us / 1000u; }
uint32_t board_cycle_count(void) { return fake_us * (uint32_t)(F_CPU / 1000000); }
void board_enter_bootloader(void) { fake_boots++; }
void board_reset(void) {}
void board_error_handler(void) {
  puts("board_error_handler");
  exit(1);
}
uint32_t board_serial(char *s) {
  (void)s;
  return 0;
}

uint8_t flashmem[FLASH_SIZE];
uint32_t flash_sector_size(uint32_t s) {
  (void)s;
  return FLASH_SECTOR_SIZE;
}
int fake_flash_ops, fake_flash_fail, fake_flash_off;
// Counts one write or erase: 0 = goes in, 1 = fails, 2 = the power is off
static int flash_op(void) {
  fake_flash_ops++;
  if (fake_flash_off && fake_flash_ops >= fake_flash_off)
    return 2;
  return fake_flash_fail && fake_flash_ops == fake_flash_fail;
}
bool flash_erase(uint32_t s) {
  if (flash_op())
    return false;
  memset(&flashmem[s * FLASH_SECTOR_SIZE], 0xFF, FLASH_SECTOR_SIZE);
  return true;
}
bool flash_read(uint32_t a, void *b, uint32_t l) {
  memcpy(b, &flashmem[a], l * 4);
  return true;
}
bool flash_write(uint32_t a, const void *b, uint32_t l) {
  const int op = flash_op();
  if (op == 2)
    return false;
  for (uint32_t i = 0; i < l; i++) {
    uint32_t now, want;
    memcpy(&now, &flashmem[a + i * 4], 4);
    memcpy(&want, (const uint8_t *)b + i * 4, 4);
    if (op)
      want |= 0xFFFF0000u; // half of the word goes in
    // As the chips: a word that is not erased does not program
    if (now != 0xFFFFFFFFu)
      return false;
    memcpy(&flashmem[a + i * 4], &want, 4);
    if (op)
      return false;
  }
  return true;
}
bool wear_leveling_busy(void) { return fake_busy; }

key_state_t key_matrix[NUM_KEYS];
intent_state_t intent_state[NUM_KEYS];
void matrix_disable_rapid_trigger(uint8_t k, bool d) { (void)k, (void)d; }
bool matrix_travel_command(const uint8_t *in, uint8_t *out) {
  (void)in, (void)out;
  return false;
}
void matrix_recalibrate(bool r) { (void)r; }
void matrix_bottom_capture(uint32_t op) { (void)op; }
bool migration_try_migrate(void) { return false; }
bool xinput_is_active(void) { return false; }
void xinput_process(uint8_t k) { (void)k; }

// As Soul AT32's board.c (r6)
bool soul_usb_high_speed(void) { return tud_speed_get() == TUSB_SPEED_HIGH; }

bool fake_mounted = true, fake_suspended;
uint8_t fake_protocol = 1;
bool tud_mounted(void) { return fake_mounted; }
bool tud_suspended(void) { return fake_suspended; }
bool tud_connected(void) { return true; }
bool tud_remote_wakeup(void) { return true; }
#if SOUL_TWO_LANES
bool fake_l2_there;
uint8_t fake_l2[64], fake_host_l2[64];
uint16_t fake_l2_len;
static bool l2_done;
int fake_disconnects, fake_connects;
bool tud_connect(void) { return ++fake_connects; }
bool tud_disconnect(void) { return ++fake_disconnects; }
void fake_host_take2(void) {
  if (!fake_l2_len)
    return;
  memcpy(fake_host_l2, fake_l2, sizeof(fake_l2));
  fake_l2_len = 0;
  l2_done = true;
}
#else
bool tud_connect(void) { return true; }
bool tud_disconnect(void) { return true; }
#endif
tusb_speed_t tud_speed_get(void) {
  return fake_high_speed ? TUSB_SPEED_HIGH : TUSB_SPEED_FULL;
}
uint8_t tud_hid_n_get_protocol(uint8_t i) {
  return i == 0 ? fake_protocol : 1;
}
bool tud_hid_n_ready(uint8_t i) {
  if (!fake_mounted || fake_suspended)
    return false;
#if SOUL_TWO_LANES
  if (i == 3)
    return fake_l2_there && !fake_l2_len && !l2_done;
#endif
  return i != 0 || (!fake_kb_len && !kb_done);
}
bool tud_hid_n_report(uint8_t i, uint8_t id, const void *r, uint16_t l) {
  (void)id;
#if SOUL_TWO_LANES
  if (i == 3) {
    if (!tud_hid_n_ready(3))
      return false;
    memcpy(fake_l2, r, l);
    fake_l2_len = l;
    return true;
  }
#endif
  if (i == 2)
    memcpy(fake_raw, r, sizeof(fake_raw)); // USB_ITF_RAW_HID: a reply
  if (i != 0)
    return true;
  if (fake_kb_len || kb_done)
    return false;
  memcpy(fake_kb, r, l);
  fake_kb_len = l;
  if (fake_kb_instant)
    fake_host_take(); // the callback comes in the next fake_usb_task
  return true;
}

void fake_host_take(void) {
  if (!fake_kb_len)
    return;
  memset(fake_host_kb, 0, sizeof(fake_host_kb));
  memcpy(fake_host_kb, fake_kb, fake_kb_len);
  fake_kb_len = 0;
  kb_done = true;
  // The USB interrupt: the keyboard endpoint's transfer is complete
  if (fake_irq_stamp)
    soul_stats_kb_taken_irq();
}

void tud_task(void) { fake_usb_task(); }
void fake_usb_task(void) {
#if SOUL_TWO_LANES
  if (l2_done) {
    l2_done = false;
    tud_hid_report_complete_cb(3, fake_host_l2, 0);
  }
#endif
  if (!kb_done)
    return;
  kb_done = false;
  tud_hid_report_complete_cb(0, fake_host_kb, 0);
}
