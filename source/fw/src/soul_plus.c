/*
 * Rapid Trigger + in the firmware (include/soul_plus.h). Nothing here runs
 * per reading: the keys are looked up four times a second, the rest is the
 * command.
 */
#include "soul_plus.h"

#include <stddef.h>
#include <string.h>

#include "eeconfig.h"
#include "soul_live.h"
#include "wear_leveling.h"

#if SOUL_RTP_ON

// (small, not fast)
#if defined(__GNUC__) && !defined(__clang__) &&                                \
    (defined(__arm__) || defined(__riscv))
#pragma GCC optimize("Os", "no-move-loop-invariants", "no-schedule-insns2")
#endif

uint8_t soul_rtp_bits[(NUM_KEYS + 7) / 8];
uint8_t soul_rtp_live;
// (so the first frame looks the keys up)
uint16_t soul_rtp_checked = 0x8000;

void soul_rtp_refresh(uint32_t now_us) {
  soul_rtp_checked = (uint16_t)(now_us >> 12);
  // The first SOUL_RTP_SLOTS keys with the flag have it
  memset(soul_rtp_bits, 0, sizeof(soul_rtp_bits));
  for (uint32_t i = 0, n = 0; i < NUM_KEYS && n < SOUL_RTP_SLOTS; i++)
    if (SOUL_KEY(i)->flags & SOUL_KEY_RTP) {
      soul_rtp_bits[i >> 3] |= (uint8_t)(1u << (i & 7u));
      n++;
    }
  // A key that is no longer one of them gives its slot back. (One let go by
  // it at that moment stays up until it is pressed again.) The new ones take
  // the free slots: there is one for each
  for (uint32_t s = 0; s < SOUL_RTP_SLOTS; s++) {
    const uint32_t key = rtp_slots[s].key1 - 1u; // (free: no key)
    if (key >= NUM_KEYS || !((soul_rtp_bits[key >> 3] >> (key & 7u)) & 1u))
      rtp_slots[s].key1 = 0;
  }
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    if ((soul_rtp_bits[i >> 3] >> (i & 7u)) & 1u)
      rtp_take(i);
  // Learning locked (Fn + L, learn[] bit 0): nothing adapts here either
  soul_rtp_live = (uint8_t)(
      (soul_settings->rtp_opts & SOUL_RTP_NO_PRESSURE
           ? RTP_LIVE_FLOOR
           : RTP_LIVE_FLOOR | RTP_LIVE_PRESSURE) |
      (soul_lp_frozen() ? RTP_LIVE_LOCKED : 0));
}

bool soul_rtp_command(const uint8_t *in, uint8_t *out) {
  uint32_t slot = 0;
  const uint8_t v = in[2];
  if (in[1] == 0) {
    slot = v;
  } else if (in[1] == 1) {
    for (uint32_t s = 0; s < SOUL_RTP_SLOTS; s++)
      if (v == 255 || v + 1u == rtp_slots[s].key1)
        rtp_forget(&rtp_slots[s]);
  } else if (in[1] == 2 && !(v & (uint8_t)~SOUL_RTP_OPTS)) {
    if (v != soul_settings->rtp_opts &&
        !wear_leveling_write(
            SOUL_SETTINGS_OFFSET + offsetof(soul_settings_t, rtp_opts), &v, 1))
      return false;
    // (in effect from the next frame)
    soul_rtp_checked ^= 0x8000;
  } else {
    return false;
  }
  out[1] = SOUL_RTP_SLOTS;
  out[2] = (uint8_t)(soul_settings->rtp_opts |
                     (SOUL_RTP_STIFF ? SOUL_RTP_HAS_STIFF : 0));
  out[3] = RTP_REPORT;
  _Static_assert(4 + SOUL_RTP_ROWS * RTP_REPORT <= 58,
                 "the Rapid Trigger + answer is one packet");
  for (uint32_t n = 0; n < SOUL_RTP_ROWS && slot < SOUL_RTP_SLOTS; n++, slot++)
    memcpy(&out[4 + n * RTP_REPORT], &rtp_slots[slot], RTP_REPORT);
  return true;
}

#endif // SOUL_RTP_ON
