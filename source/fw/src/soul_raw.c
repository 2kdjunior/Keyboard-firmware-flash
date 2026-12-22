// MAD68 one-key sensor recorder. GPL-3.0-or-later.
#include "soul_raw.h"
#if defined(SOUL_RAW_TRACE)
#include <string.h>

enum { OFF, ARMED, POST, FROZEN };
enum { CAPACITY = 128, POST_SAMPLES = 31, NONE = 255 };

uint8_t soul_raw_key = NONE;
static soul_raw_row_t rows[CAPACITY];
static uint8_t state, key = NONE, edge, count, next, after;
static uint16_t id;
static bool triggered;

static void stop(void) {
  soul_raw_key = NONE;
  soul_raw_watch(NONE);
}

soul_raw_row_t *soul_raw_begin(uint32_t us) {
  soul_raw_row_t *row = &rows[next];
  row->us = us;
  soul_raw_sample(soul_raw_key, row);
  return row;
}

void soul_raw_commit(soul_raw_row_t *row) {
  next = (next + 1u) % CAPACITY;
  if (count < CAPACITY)
    count++;
  if (state == POST) {
    if (++after == POST_SAMPLES) {
      state = FROZEN;
      stop();
    }
  } else if (edge && (row->flags & 2) && (edge == 1) == !!(row->flags & 1)) {
    triggered = true;
    state = POST;
    after = 0;
  }
}

bool soul_raw_command(const uint8_t *in, uint8_t *out) {
  memset(out + 1, 0, 63);
  switch (in[1]) {
  case 0: // status
    break;
  case 1: // arm, retaining no previous session
    if (in[2] >= NUM_KEYS || in[3] > 2 || !soul_raw_watch(in[2]))
      return false;
    id++;
    soul_raw_key = key = in[2];
    edge = in[3];
    count = next = after = 0;
    triggered = false;
    state = ARMED;
    break;
  case 2: // freeze now, including a partial post-trigger window
    if (state == OFF)
      return false;
    stop();
    state = FROZEN;
    break;
  case 3: // clear and disable
    stop();
    memset(rows, 0, sizeof(rows));
    key = NONE;
    triggered = false;
    state = OFF;
    count = next = after = edge = 0;
    break;
  case 4: { // only immutable captures are readable
    if (state != FROZEN || in[2] >= count ||
        (in[3] | (uint16_t)in[4] << 8) != id)
      return false;
    const unsigned slot = (next + CAPACITY - count + in[2]) % CAPACITY;
    out[11] = in[2];
    memcpy(out + 12, &rows[slot], sizeof(rows[slot]));
    break;
  }
  default:
    return false;
  }
  out[1] = 'R';
  out[2] = 'D';
  out[3] = 1;
  out[4] = state;
  out[5] = key;
  out[6] = edge;
  out[7] = count;
  out[8] = triggered ? (uint8_t)(count - 1u - after) : NONE;
  out[9] = (uint8_t)id;
  out[10] = (uint8_t)(id >> 8);
  return true;
}
#endif
