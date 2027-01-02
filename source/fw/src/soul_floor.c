/*
 * On-keyboard Rapid Trigger +. With Soul HE closed: tap the control, press a
 * key, hold it lightly, normally, then hard. The lights show the floor
 * verdict. A later tap of the control turns Rapid Trigger + on or off for
 * that key. Sampling runs from soul_live_task, after the report, never from
 * matrix_scan_key.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "soul_floor.h"

#include <stddef.h>

#define FLOOR_HOLD_MS 3000
#define FLOOR_SETTLE_MS 700
#define FLOOR_BOTTOM 235
#define FLOOR_LIFT 225
#define FLOOR_UP 20
#define FLOOR_LATE_MS 8000
#define FLOOR_PICK_MS 5000
#define FLOOR_RESULT_MS 8000
#define FLOOR_NOTE_MS 700
#define FLOOR_TAP_MS 300
#define FLOOR_SAMPLE_MS 64
#define FLOOR_SAMPLES 48
#define FLOOR_NEED 6
#define FLOOR_SPAN 100

static uint16_t floor_median(const uint16_t *a, uint8_t n) {
  uint16_t s[FLOOR_SAMPLES];
  if (!n)
    return 0;
  if (n > FLOOR_SAMPLES)
    n = FLOOR_SAMPLES;
  for (uint8_t i = 0; i < n; i++)
    s[i] = a[i];
  for (uint8_t i = 1; i < n; i++) {
    const uint16_t v = s[i];
    uint8_t j = i;
    while (j && s[j - 1] > v) {
      s[j] = s[j - 1];
      j--;
    }
    s[j] = v;
  }
  return (n & 1u) ? s[n / 2] : (uint16_t)((s[n / 2 - 1] + s[n / 2]) / 2u);
}

// Mean step, in hundredths of a count
static uint16_t floor_wander(const uint16_t *a, uint8_t n) {
  if (n < 2)
    return 0;
  uint32_t sum = 0;
  for (uint8_t i = 1; i < n; i++) {
    const int32_t d = (int32_t)a[i] - (int32_t)a[i - 1];
    sum += (uint32_t)(d < 0 ? -d : d);
  }
  return (uint16_t)((sum * 100u) / (uint32_t)(n - 1));
}

uint8_t soul_floor_verdict(const uint16_t *up, uint8_t n_up,
                           const uint16_t *light, uint8_t n_light,
                           const uint16_t *normal, uint8_t n_normal,
                           const uint16_t *hard, uint8_t n_hard) {
  if (n_up < 2 || n_light < 2 || n_normal < 2 || n_hard < 2)
    return SOUL_FLOOR_AGAIN;
  const uint16_t rest = floor_median(up, n_up);
  const uint16_t seat = floor_median(light, n_light);
  const int32_t dir = seat >= rest ? 1 : -1;
  const int32_t span = dir * ((int32_t)seat - (int32_t)rest);
  if (span < FLOOR_SPAN)
    return SOUL_FLOOR_AGAIN;
  uint16_t w0 = floor_wander(light, n_light);
  uint16_t w1 = floor_wander(normal, n_normal);
  uint16_t w2 = floor_wander(hard, n_hard);
  // median of three wanders
  if (w0 > w1) {
    const uint16_t t = w0;
    w0 = w1;
    w1 = t;
  }
  if (w1 > w2) {
    const uint16_t t = w1;
    w1 = w2;
    w2 = t;
  }
  if (w0 > w1) {
    const uint16_t t = w0;
    w0 = w1;
    w1 = t;
  }
  uint16_t noise = w1;
  if (noise < 50)
    noise = 50;
  if (noise > 200)
    noise = 200;
  const int32_t need = (FLOOR_NEED * (int32_t)noise) / 100;
  const int32_t squash =
      dir * ((int32_t)floor_median(normal, n_normal) - (int32_t)seat);
  const int32_t firm =
      dir * ((int32_t)floor_median(hard, n_hard) - (int32_t)seat);
  const int32_t half = need / 2 > 2 ? need / 2 : 2;
  if (squash < -half)
    return SOUL_FLOOR_AGAIN;
  if (squash >= 2 * need)
    return SOUL_FLOOR_WELL;
  if (squash >= need)
    return SOUL_FLOOR_WORKS;
  if (firm >= need)
    return SOUL_FLOOR_FIRM;
  return SOUL_FLOOR_STIFF;
}

#if !defined(SOUL_FLOOR_HOST) && SOUL_FLOOR

#include "eeconfig.h"
#include "hardware/hardware.h"
#include "keycodes.h"
#include "layout.h"
#include "matrix.h"
#include "wear_leveling.h"

#include <stddef.h>
#include <string.h>

enum {
  ST_IDLE = 0,
  ST_PICK,
  ST_WAIT,
  ST_SETTLE,
  ST_HOLD,
  ST_RESULT,
};

enum {
  NOTE_NONE = 0,
  NOTE_ON,
  NOTE_OFF,
  NOTE_NO,
};

static struct {
  uint8_t st, key, phase, verdict, note, menu, note_key, profile;
  uint8_t n[4];
  uint16_t samp[4][FLOOR_SAMPLES];
  uint32_t ms, sample_ms, note_ms, down_ms;
  bool held;
} fl;

static void floor_add(uint8_t phase, uint16_t adc) {
  if (fl.n[phase] < FLOOR_SAMPLES)
    fl.samp[phase][fl.n[phase]++] = adc;
}

static void floor_clear(void) {
  fl.st = ST_IDLE;
  fl.held = false;
  fl.key = 255;
  memset(fl.n, 0, sizeof(fl.n));
}

static void floor_note(uint8_t note, uint8_t key) {
  fl.note = note;
  fl.note_key = key;
  fl.note_ms = timer_read();
}

// The result light and the later toggle share one window. When it ends,
// the key is no longer part of a check.
static void floor_expire(void) {
  if (fl.key < NUM_KEYS && (fl.st == ST_RESULT || fl.st == ST_IDLE) &&
      timer_read() - fl.ms >= FLOOR_RESULT_MS) {
    fl.st = ST_IDLE;
    fl.key = 255;
  }
}

// A profile change drops the check and the later toggle, so a write cannot
// land on the key of the profile that is showing now.
static bool floor_profile_changed(void) {
  floor_expire();
  if (eeconfig->current_profile == fl.profile)
    return false;
  if (fl.st == ST_IDLE && fl.key >= NUM_KEYS)
    return false;
  const uint8_t key_lit = fl.key;
  floor_clear();
  floor_note(NOTE_NO, key_lit);
  return true;
}

ROOM_COLD void soul_floor_init(void) {
  memset(&fl, 0, sizeof(fl));
  fl.key = 255;
  fl.note_key = 255;
}

static bool floor_toggle(uint8_t key) {
  if (eeconfig->current_profile != fl.profile)
    return false;
  const uint8_t p = fl.profile;
  soul_key_t k = soul_settings->keys[p][key];
  const bool on = (k.flags & SOUL_KEY_RTP) != 0;
  if (!on) {
    if (!CURRENT_PROFILE.actuation_map[key].rt_down)
      return false;
    uint8_t n = 0;
    for (uint32_t i = 0; i < NUM_KEYS; i++)
      if (soul_settings->keys[p][i].flags & SOUL_KEY_RTP)
        n++;
    if (n >= SOUL_RTP_SLOTS)
      return false;
    k.flags |= SOUL_KEY_RTP;
  } else {
    k.flags &= (uint8_t)~SOUL_KEY_RTP;
  }
  if (!wear_leveling_write(
          SOUL_SETTINGS_OFFSET + offsetof(soul_settings_t, keys) +
              ((uint32_t)p * NUM_KEYS + key) * sizeof(soul_key_t),
          &k, sizeof(k)))
    return false;
  soul_rtp_checked ^= 0x8000;
  return true;
}

static void floor_finish(uint8_t verdict) {
  fl.verdict = verdict;
  fl.st = ST_RESULT;
  fl.ms = timer_read();
}

void soul_floor_press(uint8_t key) {
  fl.menu = key;
  fl.held = true;
  fl.down_ms = timer_read();
}

void soul_floor_release(uint8_t key) {
  if (!fl.held || key != fl.menu)
    return;
  fl.held = false;
  if (timer_read() - fl.down_ms >= FLOOR_TAP_MS)
    return;
  const uint32_t now = timer_read();
  floor_expire();
  if (floor_profile_changed())
    return;
  if (fl.st == ST_RESULT ||
      (fl.st == ST_IDLE && fl.key < NUM_KEYS && now - fl.ms < FLOOR_RESULT_MS)) {
    const uint8_t key_lit = fl.key;
    const bool was =
        (soul_settings->keys[fl.profile][fl.key].flags & SOUL_KEY_RTP) != 0;
    floor_note(floor_toggle(fl.key) ? (was ? NOTE_OFF : NOTE_ON) : NOTE_NO,
               key_lit);
    fl.st = ST_IDLE;
    fl.key = 255;
    return;
  }
  if (fl.st != ST_IDLE) {
    const uint8_t key_lit = fl.key;
    floor_clear();
    floor_note(NOTE_NO, key_lit);
    return;
  }
  floor_clear();
  fl.st = ST_PICK;
  fl.profile = eeconfig->current_profile;
  fl.ms = now;
}

bool soul_floor_capture(uint8_t key) {
  if (fl.st == ST_IDLE || fl.st == ST_RESULT)
    return false;
  const uint8_t kc = layout_current_keycode(key);
  if (kc == KC_ESCAPE) {
    const uint8_t key_lit = fl.key;
    floor_clear();
    floor_note(NOTE_NO, key_lit);
    return true;
  }
  if (fl.st != ST_PICK)
    return key == fl.key;
  if (kc >= SP_TO_MIN)
    return false;
  fl.key = key;
  fl.st = ST_WAIT;
  fl.phase = 0;
  fl.ms = timer_read();
  fl.sample_ms = fl.ms;
  memset(fl.n, 0, sizeof(fl.n));
  return true;
}

void soul_floor_task(void) {
  floor_expire();
  if (floor_profile_changed())
    return;
  if (fl.st == ST_IDLE || fl.st == ST_RESULT)
    return;
  const uint32_t now = timer_read();
  if (fl.st == ST_PICK) {
    if (now - fl.ms > FLOOR_PICK_MS)
      floor_clear();
    return;
  }
  if (fl.key >= NUM_KEYS) {
    floor_clear();
    return;
  }
  const uint8_t dist = key_matrix[fl.key].distance;
  const uint16_t adc = key_matrix[fl.key].adc_filtered;
  if (fl.st == ST_WAIT) {
    // Rest first: the pick press may already be at the bottom, so wait
    // until the key is let go, then record rest, then the light hold.
    if (dist <= FLOOR_UP && now - fl.sample_ms >= FLOOR_SAMPLE_MS) {
      floor_add(0, adc);
      fl.sample_ms = now;
    }
    if (fl.n[0] >= 2 && dist >= FLOOR_BOTTOM) {
      fl.st = ST_SETTLE;
      fl.phase = 1;
      fl.ms = now;
      return;
    }
    if (now - fl.ms > FLOOR_LATE_MS)
      floor_finish(SOUL_FLOOR_AGAIN);
    return;
  }
  if (dist < FLOOR_LIFT) {
    floor_finish(SOUL_FLOOR_AGAIN);
    return;
  }
  if (fl.st == ST_SETTLE) {
    if (now - fl.ms >= FLOOR_SETTLE_MS) {
      fl.st = ST_HOLD;
      fl.ms = now;
      fl.sample_ms = now;
      fl.n[fl.phase] = 0;
    }
    return;
  }
  // ST_HOLD
  if (now - fl.sample_ms >= FLOOR_SAMPLE_MS && dist >= FLOOR_BOTTOM) {
    floor_add(fl.phase, adc);
    fl.sample_ms = now;
  }
  if (now - fl.ms < FLOOR_HOLD_MS)
    return;
  if (fl.phase < 3) {
    fl.phase++;
    fl.st = ST_SETTLE;
    fl.ms = now;
    return;
  }
  floor_finish(soul_floor_verdict(fl.samp[0], fl.n[0], fl.samp[1], fl.n[1],
                                  fl.samp[2], fl.n[2], fl.samp[3], fl.n[3]));
}

bool soul_floor_lit(void) {
  return fl.st != ST_IDLE ||
         (fl.note && timer_read() - fl.note_ms < FLOOR_NOTE_MS);
}

static bool floor_rgb(uint8_t rgb[3], uint8_t r, uint8_t g, uint8_t b) {
  rgb[0] = r;
  rgb[1] = g;
  rgb[2] = b;
  return true;
}

bool soul_floor_paint(uint8_t key, uint8_t rgb[3]) {
  const uint32_t now = timer_read();
  if (fl.note && now - fl.note_ms < FLOOR_NOTE_MS && key == fl.note_key) {
    if (fl.note == NOTE_ON)
      return floor_rgb(rgb, 0, 160, 0);
    if (fl.note == NOTE_OFF)
      return floor_rgb(rgb, 40, 40, 40);
    return floor_rgb(rgb, 180, 0, 0);
  }
  if (fl.st == ST_IDLE)
    return false;
  if (fl.st == ST_PICK)
    return floor_rgb(rgb, 24, 24, 24);
  if (key != fl.key)
    return floor_rgb(rgb, 8, 8, 8);
  if (fl.st == ST_WAIT)
    return floor_rgb(rgb, 140, 140, 140);
  if (fl.st == ST_SETTLE || fl.st == ST_HOLD) {
    if (fl.phase == 1)
      return floor_rgb(rgb, 0, 40, 180);
    if (fl.phase == 2)
      return floor_rgb(rgb, 0, 150, 0);
    return floor_rgb(rgb, 180, 140, 0);
  }
  // result
  switch (fl.verdict) {
  case SOUL_FLOOR_WELL:
  case SOUL_FLOOR_WORKS:
    return floor_rgb(rgb, 0, 180, 0);
  case SOUL_FLOOR_FIRM:
    return floor_rgb(rgb, 180, 160, 0);
  case SOUL_FLOOR_STIFF:
    return floor_rgb(rgb, 200, 80, 0);
  default:
    return floor_rgb(rgb, 160, 160, 160);
  }
}

#endif
