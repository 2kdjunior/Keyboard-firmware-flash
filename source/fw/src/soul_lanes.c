/*
 * Two keyboard lanes: the setting, the way back when a PC will not have it,
 * and the try-out that measures what the PC does (include/soul_lanes.h). The
 * reports themselves are in hid.c.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "soul_lanes.h"

#if SOUL_TWO_LANES

#include <stddef.h>
#include <string.h>

#include "eeconfig.h"
#include "hardware/hardware.h"
#include "soul.h"
#include "tusb.h"
#include "usb_poll.h"
#include "wear_leveling.h"

static bool lanes_save(uint8_t v) {
  return wear_leveling_write(
      SOUL_SETTINGS_OFFSET + offsetof(soul_settings_t, two_lanes), &v, 1);
}

// This power-up: the PC did not set the keyboard up with two lanes
static bool lanes_fell;
// ... and it has not been set up with one lane since
static bool lanes_blame;

bool soul_lanes_wanted(void) {
  return soul_settings->two_lanes == SOUL_LANES_ON && !lanes_fell &&
         (eeconfig->options.raw & USB_POLL_OPTION_BITS) == 0x0004; // 8000 Hz
}

//--------------------------------------------------------------------+
// The try-out
//--------------------------------------------------------------------+

volatile bool soul_lanes_trying;

typedef struct {
  uint32_t min, max, sum, n; // cycles
} lanes_span_t;

// What the program gets to see, as it is (the reply's bytes 8..55): it does
// the sums
static struct {
  uint32_t ms; // how long it ran (0 = no try-out done)
  uint32_t taken[2];
  uint32_t second_first; // microframes in which lane 2 came before lane 1
  lanes_span_t gap;      // between the two lanes inside one microframe
  lanes_span_t after;    // lane 1 after the start of the microframe
} lanes_try;
static uint32_t lanes_try_since;
// The microframe going on
static struct {
  uint32_t sof, at[2];
  uint32_t seen;
} lanes_now;

static void lanes_span(lanes_span_t *s, uint32_t cycles) {
  if (!s->n || cycles < s->min)
    s->min = cycles;
  if (cycles > s->max)
    s->max = cycles;
  s->sum += cycles; // 16,000 x 125 us: under 2^32 cycles
  s->n++;
}

void soul_lanes_irq(uint32_t what, uint32_t cycles) {
  if (what & SOUL_LANES_IRQ_SOF) {
    lanes_now.sof = cycles;
    lanes_now.seen = SOUL_LANES_IRQ_SOF;
  }
  for (uint32_t l = 0; l < 2; l++)
    if (what & (1u << l)) {
      lanes_try.taken[l]++;
      lanes_now.at[l] = cycles;
      if (l == 0 && (lanes_now.seen & SOUL_LANES_IRQ_SOF))
        lanes_span(&lanes_try.after, cycles - lanes_now.sof);
      lanes_now.seen |= 1u << l;
    }
  if ((lanes_now.seen & 7u) == 7u) {
    // Both in this microframe (once: the next one starts empty)
    const int32_t d = (int32_t)(lanes_now.at[1] - lanes_now.at[0]);
    lanes_span(&lanes_try.gap, (uint32_t)(d < 0 ? -d : d));
    lanes_try.second_first += d < 0;
    lanes_now.seen = 0;
  }
}

//--------------------------------------------------------------------+
// Main loop
//--------------------------------------------------------------------+

void soul_lanes_task(void) {
  static bool talked;
  static uint32_t since;
  if (soul_lanes_trying &&
      timer_elapsed(lanes_try_since) >= SOUL_LANES_TRY_MS) {
    soul_lanes_trying = false;
    lanes_try.ms = timer_elapsed(lanes_try_since);
  }
  if (tud_mounted()) {
    talked = false;
    if (lanes_blame) {
      lanes_blame = false;
      if (timer_elapsed(since) < SOUL_LANES_BLAME_MS)
        lanes_save(SOUL_LANES_REFUSED);
    }
    return;
  }
  // A PC that says nothing (off, asleep) is not refusing anything
  if (!soul_lanes_wanted() || tud_suspended())
    return;
  if (!talked) {
    talked = tud_connected();
    since = timer_read();
  } else if (timer_elapsed(since) >= SOUL_LANES_SETUP_MS) {
    lanes_fell = lanes_blame = true;
    talked = false;
    since = timer_read();
    command_reconnect_usb();
  }
}

//--------------------------------------------------------------------+
// Command 0xBC LANES
//--------------------------------------------------------------------+

_Static_assert(sizeof(lanes_try) == 48, "docs/PROTOCOL.md 0xBC");

bool soul_lanes_command(const uint8_t *in, uint8_t *out) {
  switch (in[1]) {
  case 0:
    break;
  case 1: {
    if (in[2] > 1 || in[3] > 3 || (in[2] && in[3]))
      return false;
    eeconfig_options_t o = eeconfig->options;
    o.high_polling_rate_enabled = true;
    o.poll_slower = in[3] & 3u;
    if (!lanes_save(in[2]) || !EECONFIG_WRITE(options, &o))
      return false;
    lanes_fell = lanes_blame = false;
    command_reconnect_usb();
    break;
  }
  case 2:
    if (!tud_mounted())
      return false;
    if (!soul_lanes_trying) {
      memset(&lanes_try, 0, sizeof(lanes_try));
      lanes_try_since = timer_read();
      soul_lanes_trying = true;
    }
    break;
  default:
    return false;
  }
  out[1] = soul_settings->two_lanes;
  out[2] = hid_lane2_state;
  out[3] = hid_lane2_drops;
  out[4] = soul_lanes_trying ? 1 : lanes_try.ms ? 2 : 0;
  out[5] = (uint8_t)(F_CPU / 1000000u); // cycles in a microsecond
  if (out[4] == 2)
    memcpy(&out[8], &lanes_try, sizeof(lanes_try));
  return true;
}
#endif
