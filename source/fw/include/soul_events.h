/*
 * Soul: the event log (2.10). Why each stroke ended, and a short travel trace
 * around each early fire, kept in RAM for the program's "What fired and why".
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 */
#pragma once

#include "common.h"

#if defined(SOUL_SETTINGS_OFFSET)

#include "soul.h"

// Events kept (a power of two, 0 = no event log). About 12 B each, plus about
// 2 KB for the per-key state and the traces. Small boards leave it out: the
// generic Soul AT32 build (flash; the updater builds have it) and the Keychron HE builds (64 KB RAM).
#if !defined(SOUL_EVENTS)
#if (defined(SOUL_AT32_UNIVERSAL) && !defined(SOUL_AT32_VENDOR)) || \
    defined(KEYCHRON_HE)
#define SOUL_EVENTS 0
#else
#define SOUL_EVENTS 256
#endif
#endif

// Tournament mode per profile (0xD5 sub-ops 2 / 3) and a profile switch from
// the program waiting until every key is up (0xB0): 2.10, about 0.6 KB of
// flash. The generic AT32 build has no room and leaves them out (the updater
// builds have them) (0xD5 2 / 3
// refused there, 0xB0 switches at once as before).
#if !defined(SOUL_TOURN_PROFILES)
#if defined(SOUL_AT32_UNIVERSAL) && !defined(SOUL_AT32_VENDOR)
#define SOUL_TOURN_PROFILES 0
#else
#define SOUL_TOURN_PROFILES 1
#endif
#endif

// A profile key on the keyboard was pressed: a 0xB0 switch still waiting
// for the keys to come up is dropped (it is older than the player's choice)
#if SOUL_TOURN_PROFILES
void soul_profile_cancel_pending(void);
#else
static inline void soul_profile_cancel_pending(void) {}
#endif

#if SOUL_EVENTS

// One event (12 bytes, as 0xB4 sends it)
//   [0] key
//   [1] bits 0-3 why the stroke ended (SOUL_EV_*), bit 4 Lowest point mode,
//       bit 5 a fast (early) press, bit 6 rebound (started within
//       SOUL_EV_REBOUND_MS of the key's last fired stroke), bit 7 you marked
//       it a misclick afterwards
//   [2] bits 0-5 what it changed (LP_CHG_*), bit 6 a trace was kept ([9]),
//       bit 7 the Proof Recorder's trial rule would have refused this fire
//       (2.11)
//       (a mark: [2] = what the mark changed, 1 Lowest point step, 2 the
//       key's own Intent speed limit)
//   [3] deepest travel [4] travel where it fired (0 = never)
//   [5] fastest downward speed, units/ms [6] start to fire, 0.1 ms units
//   [7] held, 4 ms units [8] Lowest point step after (255 = not Lowest point;
//       a mark: the new value) [9] the trace's number
//   [10..11] when it ended, ms (low 16 bits of the board's clock)
#define SOUL_EV_SIZE 12
// Why: 1-7 are LP_OUT_*, and
#define SOUL_EV_SHADOWED 8 // never fired: the neighbour shadow held it back
#define SOUL_EV_MARK 9     // you marked the key's last early fire a misclick
#define SOUL_EV_LP 0x10
#define SOUL_EV_FAST 0x20
#define SOUL_EV_REBOUND 0x40
#define SOUL_EV_MARKED 0x80
#define SOUL_EV_TRACE 0x40
#define SOUL_EV_REBOUND_MS 20
// A key's travel must reach this to start a stroke (keys outside Lowest
// point mode; about 0.1 mm), and be back under SOUL_EV_END, not pressed, to
// end it. A stroke that never fired is logged only from SOUL_EV_MIN_UNFIRED
// deep (about 0.15 mm), so sensor wobble does not fill the log.
#define SOUL_EV_GATE 6
#define SOUL_EV_END 3
#define SOUL_EV_MIN_UNFIRED 10

// Traces: samples before the fire (the fire's own included) and after
#define SOUL_EV_PRE 8
#define SOUL_EV_POST 24
#define SOUL_EV_TRACES 8

#endif

#if SOUL_EVENTS
// Once per scan before the keys
void soul_ev_scan_begin(uint32_t now_us);
// The travel of every key over the last SOUL_EV_PRE scans (for the traces);
// this scan's column
extern uint8_t soul_ev_pre[NUM_KEYS][SOUL_EV_PRE];
extern uint8_t soul_ev_frame;
// Non-zero: the key is in a stroke or recording a trace
extern uint8_t soul_ev_busy[NUM_KEYS];
#define SOUL_EV_BUSY_TRACE 0x08 // recording a trace
// The rest of soul_ev_key: `bits` SOUL_EVB_* (pressed now, before, decided
// by Intent Trigger, held back by the neighbour shadow this scan)
#define SOUL_EVB_PRESSED 0x01
#define SOUL_EVB_WAS_PRESSED 0x02
#define SOUL_EVB_INTENT 0x04
#define SOUL_EVB_SHADOWED 0x08
void soul_ev_key_slow(uint32_t key, uint32_t raw, uint32_t bits,
                      uint32_t now_us);
// Once per key per scan, after its state is known (soul_scan_key): `raw`
// the travel before dead zones. Kept short: most keys most of the time are
// at rest with nothing going on.
static inline void soul_ev_key(uint32_t key, uint32_t raw, bool pressed,
                               bool was_pressed, bool intent,
                               uint32_t now_us) {
  soul_ev_pre[key][soul_ev_frame] = (uint8_t)raw;
  if (raw < SOUL_EV_GATE && !pressed && !was_pressed && !soul_ev_busy[key] &&
      !soul_lp_keys[key].outcome)
    return;
  soul_ev_key_slow(key, raw,
                   (pressed ? SOUL_EVB_PRESSED : 0u) |
                       (was_pressed ? SOUL_EVB_WAS_PRESSED : 0u) |
                       (intent ? SOUL_EVB_INTENT : 0u) |
                       (intent && intent_state[key].held_back &&
                                soul_shadow_on(key)
                            ? SOUL_EVB_SHADOWED
                            : 0u),
                   now_us);
}
// The misclick key / 0xB1 marked `key`
void soul_ev_mark(uint8_t key, uint8_t kind, uint8_t value);
// Proof Recorder (2.11): once per Intent / Lowest point key per scan, after
// intent_step_cfm: judge the press by the trial rule (soul_trial_ok). Event
// byte [2] bit 7 (SOUL_EV_REFUSED) = the trial would have refused that fire.
#define SOUL_EV_REFUSED 0x80
void soul_trial_note(uint32_t key, uint8_t distance, uint8_t firm);
// 0xB9 PROOF
bool soul_proof_command(const uint8_t *in, uint8_t *out);
// 0xB4 EVENTS and 0xB6 SNAPSHOT; false = refused (or no event log here)
bool soul_ev_command(const uint8_t *in, uint8_t *out);
#else
static inline void soul_ev_scan_begin(uint32_t now_us) { (void)now_us; }
static inline void soul_ev_key(uint32_t key, uint32_t raw, bool pressed,
                               bool was_pressed, bool intent,
                               uint32_t now_us) {
  (void)key, (void)raw, (void)pressed, (void)was_pressed, (void)intent,
      (void)now_us;
}
static inline void soul_ev_mark(uint8_t key, uint8_t kind, uint8_t value) {
  (void)key, (void)kind, (void)value;
}
static inline void soul_trial_note(uint32_t key, uint8_t distance,
                                   uint8_t firm) {
  (void)key, (void)distance, (void)firm;
}
#endif

#else
static inline void soul_profile_cancel_pending(void) {}
#endif
