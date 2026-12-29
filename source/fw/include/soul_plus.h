/*
 * Rapid Trigger + in the firmware (4.0). The rule itself is
 * core/soul_rtp.h: a held key lets go when the finger starts to ease off,
 * before the key has moved. Here: which keys have it (the SOUL_KEY_RTP flag
 * of the current profile, on keys with Rapid Trigger on), the one call in the
 * per-key step of matrix.c, and command 0xBF.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "soul.h"
#include "soul_rtp.h"

#if SOUL_RTP && defined(SOUL_SETTINGS_OFFSET)
#define SOUL_RTP_ON 1
#else
#define SOUL_RTP_ON 0
#endif

// soul_settings->rtp_opts
enum {
  // Rule 2 (pressure) never lets go: off the floor only
  SOUL_RTP_NO_PRESSURE = 1u << 0,
  SOUL_RTP_OPTS = 0x01,
  // In the answer only (4.1), never saved or set: this firmware has the
  // pressure part on a stiff floor too (SOUL_RTP_STIFF)
  SOUL_RTP_HAS_STIFF = 1u << 7,
};

// Command 0xBF. in [1]: 0 read ([2] the first slot wanted) / 1 forget ([2]
// key, 255 = every key) / 2 set ([2] options, saved). out [1] slots: the keys
// that can have it at once [2] options [3] RTP_REPORT, then from [4] the
// first RTP_REPORT bytes of up to SOUL_RTP_ROWS slots (after a forget or a
// set: from slot 0), as they are (rtp_slot_t in core/soul_rtp.h: seat, spread,
// squash, noise, lead, score, step, seats, flags, clean, odd, wrongs, trim,
// key + 1 (0 = free), 0, state, bits)
#define SOUL_CMD_RTP 0xBF
#define SOUL_RTP_ROWS 3

#if SOUL_RTP_ON
// A bit per key: it has a slot (the per-key step looks here first)
extern uint8_t soul_rtp_bits[(NUM_KEYS + 7) / 8];
// RTP_LIVE_* for the current settings
extern uint8_t soul_rtp_live;
// When the keys were last looked up (4 ms ticks)
extern uint16_t soul_rtp_checked;
void soul_rtp_refresh(uint32_t now_us);

// Start of a frame: the keys that have it are looked up again four times a
// second (a setting or the profile may have changed)
static inline void soul_rtp_frame(uint32_t now_us) {
  if ((uint16_t)((now_us >> 12) - soul_rtp_checked) >= 64u)
    soul_rtp_refresh(now_us);
}

// The key's slot, or NULL
static inline rtp_slot_t *soul_rtp_key(uint32_t key) {
  return (soul_rtp_bits[key >> 3] >> (key & 7u)) & 1u ? rtp_slot(key) : NULL;
}

// The pressure part has just called a let-go on this key: read it as often
// as a moving one until that is proven right or wrong (rtp_wants)
static inline bool soul_rtp_wants(uint32_t key) {
  const rtp_slot_t *s = soul_rtp_key(key);
  return s && rtp_wants(s);
}
// Always reading (matrix_live_send in matrix.c): while nothing moves, such a
// key is read as often as one that does, for those few ms
#define SOUL_RTP_WANTS(key) soul_rtp_wants(key)
// Forget what the key has learned (Fn + K)
static inline void soul_rtp_forget(uint32_t key) {
  rtp_slot_t *s = soul_rtp_key(key);
  if (s)
    rtp_forget(s);
}
// A learner outside may make a key stricter (+) or looser (-), -2..+2 steps
// (soul_rtp_key(key) is what the key has learned)
static inline void soul_rtp_trim(uint32_t key, int8_t trim) {
  rtp_slot_t *s = soul_rtp_key(key);
  if (s)
    s->trim = trim < -2 ? -2 : trim > 2 ? 2 : trim;
}
bool soul_rtp_command(const uint8_t *in, uint8_t *out);
#else
static inline void soul_rtp_frame(uint32_t now_us) { (void)now_us; }
static inline bool soul_rtp_wants(uint32_t key) {
  (void)key;
  return false;
}
static inline void soul_rtp_trim(uint32_t key, int8_t trim) {
  (void)key, (void)trim;
}
static inline void soul_rtp_forget(uint32_t key) { (void)key; }
static inline bool soul_rtp_command(const uint8_t *in, uint8_t *out) {
  (void)in, (void)out;
  return false;
}
#endif
