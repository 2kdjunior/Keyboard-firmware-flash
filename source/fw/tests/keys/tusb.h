// The keys PC test's stand-in for TinyUSB: its HID definitions (the real
// class/hid/hid.h) and the device calls the firmware makes, answered by
// keys_fake.c
#pragma once
#include "common/tusb_common.h"
#include "class/hid/hid.h"
void tud_task(void);
bool tud_mounted(void);
bool tud_suspended(void);
bool tud_connected(void);
bool tud_hid_n_ready(uint8_t instance);
bool tud_hid_n_report(uint8_t instance, uint8_t report_id, const void *report,
                      uint16_t len);
uint8_t tud_hid_n_get_protocol(uint8_t instance);
bool tud_remote_wakeup(void);
bool tud_connect(void);
bool tud_disconnect(void);
tusb_speed_t tud_speed_get(void);
void tud_hid_report_complete_cb(uint8_t instance, const uint8_t *report,
                                uint16_t len);
