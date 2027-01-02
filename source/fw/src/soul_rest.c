/*
 * On-keyboard rest-trust at plug-in. matrix_scan calls soul_rest_task once
 * a scan until rest is trusted. The key path only asks soul_rest_trusted().
 */
#include "soul_rest.h"

#if SOUL_REST

#include "hardware/hardware.h"
#include "matrix.h"

// Every key must rest at 0 this long before rest is trusted
#define REST_SETTLE_MS 400

static bool trusted;
static uint32_t ok_since;
static bool waiting;

static bool key_ok(uint8_t key) {
  return soul_rest_key_ok(matrix_key_rest(key), matrix_key_travel(key),
                          matrix_key_rest_is(key));
}

static bool every_key_ok(void) {
  const uint32_t keys = matrix_key_count();
  for (uint32_t i = 0; i < keys; i++)
    if (!key_ok((uint8_t)i))
      return false;
  return keys != 0;
}

void soul_rest_restart(void) {
  trusted = false;
  waiting = false;
  ok_since = 0;
}

void soul_rest_task(void) {
  if (trusted)
    return;
  const uint32_t now = timer_read();
  if (!every_key_ok()) {
    waiting = false;
    return;
  }
  if (!waiting) {
    waiting = true;
    ok_since = now;
    return;
  }
  if (now - ok_since >= REST_SETTLE_MS)
    trusted = true;
}

bool soul_rest_trusted(void) { return trusted; }

bool soul_rest_lit(void) { return !trusted; }

bool soul_rest_paint(uint8_t key, uint8_t rgb[3]) {
  if (trusted || key >= matrix_key_count())
    return false;
  if (key_ok(key)) {
    rgb[0] = 8;
    rgb[1] = 8;
    rgb[2] = 8;
  } else {
    rgb[0] = 180;
    rgb[1] = 0;
    rgb[2] = 0;
  }
  return true;
}

#endif
