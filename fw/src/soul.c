/*
 * Soul: dead zones, Intent Trigger and Key Print for libhmk boards.
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 *
 * The logic lives in core/soul_core.c (tested on the PC with `make -C core
 * test`); this file stores the settings and answers the control app.
 */
#include "soul.h"

#if defined(SOUL_SETTINGS_OFFSET)

#include "eeconfig.h"
#include "hardware/hardware.h"
#include "matrix.h"
#include "wear_leveling.h"
#include "layout.h"
#include "advanced_keys.h"
#include "hid.h"
#include "keycodes.h"

#include <string.h>

_Static_assert(sizeof(eeconfig_t) <= SOUL_SETTINGS_OFFSET,
               "libhmk settings run into the Soul settings");
_Static_assert(SOUL_SETTINGS_OFFSET + sizeof(soul_settings_t) <= WL_VIRTUAL_SIZE,
               "Soul settings do not fit the settings space");

const soul_settings_t *soul_settings;
key_print_t soul_kp;
soul_bump_t soul_bump;
lp_learned_t soul_lp_learned[NUM_KEYS];
lp_key_t soul_lp_keys[NUM_KEYS];
bool soul_lp_dirty;

#define SOUL_WRITE(field, value, len)                                          \
  wear_leveling_write(SOUL_SETTINGS_OFFSET + offsetof(soul_settings_t, field), \
                      value, len)

//--------------------------------------------------------------------+
// Time
//--------------------------------------------------------------------+

uint32_t soul_now_us(void) {
  static uint32_t last_cycles, us, rem;
  const uint32_t cycles = board_cycle_count();
  // Unsigned difference is right across the counter wrap; called every scan,
  // so the gap is always far below 25 s
  rem += cycles - last_cycles;
  last_cycles = cycles;
  const uint32_t per_us = F_CPU / 1000000;
  us += rem / per_us;
  rem %= per_us;
  return us;
}

//--------------------------------------------------------------------+
// Settings
//--------------------------------------------------------------------+

#if defined(SOUL_AT32_UNIVERSAL)
// The movement keys come from the wiring block the key finder wrote
#include "soul_at32.h"
#undef SOUL_KEY_A
#undef SOUL_KEY_D
#undef SOUL_KEY_W
#undef SOUL_KEY_S
static uint8_t default_pairs[SOUL_NUM_PAIRS][2] = {
    {255, 255}, {255, 255}, {255, 255}, {255, 255}};
static void soul_fill_default_pairs(void) {
  default_pairs[0][0] = sa_key(2);
  default_pairs[0][1] = sa_key(3);
  default_pairs[1][0] = sa_key(4);
  default_pairs[1][1] = sa_key(5);
  for (uint8_t p = 0; p < 2; p++)
    if (default_pairs[p][0] >= NUM_KEYS || default_pairs[p][1] >= NUM_KEYS)
      default_pairs[p][0] = default_pairs[p][1] = 255;
}
#elif defined(SOUL_BOARD_BLOCK)
// The movement keys come from the board block the Soul HE program filled in
#include "soul_board.h"
#undef SOUL_KEY_A
#undef SOUL_KEY_D
#undef SOUL_KEY_W
#undef SOUL_KEY_S
static uint8_t default_pairs[SOUL_NUM_PAIRS][2] = {
    {255, 255}, {255, 255}, {255, 255}, {255, 255}};
static void soul_fill_default_pairs(void) {
  default_pairs[0][0] = soul_board.key_a;
  default_pairs[0][1] = soul_board.key_d;
  default_pairs[1][0] = soul_board.key_w;
  default_pairs[1][1] = soul_board.key_s;
  for (uint8_t p = 0; p < 2; p++)
    if (default_pairs[p][0] >= NUM_KEYS || default_pairs[p][1] >= NUM_KEYS)
      default_pairs[p][0] = default_pairs[p][1] = 255;
}
#else
static void soul_fill_default_pairs(void) {}
static const uint8_t default_pairs[SOUL_NUM_PAIRS][2] = {
#if defined(SOUL_KEY_A) && defined(SOUL_KEY_D)
    {SOUL_KEY_A, SOUL_KEY_D},
#else
    {255, 255},
#endif
#if defined(SOUL_KEY_W) && defined(SOUL_KEY_S)
    {SOUL_KEY_W, SOUL_KEY_S},
#else
    {255, 255},
#endif
    {255, 255},
    {255, 255},
};
#endif

static void soul_load_pairs(void) {
  for (uint8_t p = 0; p < SOUL_NUM_PAIRS; p++)
    kp_set_pair(&soul_kp, p, soul_settings->pairs[p][0],
                soul_settings->pairs[p][1]);
}

#define SOUL_QSTOP_DEFAULT_MS 40
#define SOUL_QSTOP_MAX_MS 150
// A key has to be held this long before its let-go is a stop (a short tap
// barely moves you)
#define SOUL_QSTOP_HELD_US 80000u

// Lowest point mode and Quick Stop off everywhere, nothing learned yet
static bool soul_lp_defaults(void) {
  bool ok = true;
  const uint8_t off[NUM_PROFILES] = {0};
  ok &= SOUL_WRITE(lowest, off, sizeof(off));
  ok &= SOUL_WRITE(qstop, off, sizeof(off));
  uint8_t ms[NUM_PROFILES];
  memset(ms, SOUL_QSTOP_DEFAULT_MS, sizeof(ms));
  ok &= SOUL_WRITE(qstop_ms, ms, sizeof(ms));
  soul_multi_t none[SOUL_NUM_MULTI];
  memset(none, 255, sizeof(none));
  for (uint32_t p = 0; p < NUM_PROFILES; p++)
    ok &= SOUL_WRITE(multi[p], none, sizeof(none));
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    lp_reset_key(&soul_lp_keys[i], &soul_lp_learned[i]);
    ok &= SOUL_WRITE(learned[i], &soul_lp_learned[i], sizeof(lp_learned_t));
  }
  return ok;
}

static void soul_lp_load(void) {
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    lp_learned_t l;
    lp_reset_key(&soul_lp_keys[i], &l);
    soul_lp_learned[i] = soul_settings->learned[i];
  }
}

bool soul_reset(void) {
  static const soul_key_t def = SOUL_KEY_DEFAULT;
  bool ok = true;
  for (uint32_t p = 0; p < NUM_PROFILES; p++)
    for (uint32_t i = 0; i < NUM_KEYS; i++)
      ok &= SOUL_WRITE(keys[p][i], &def, sizeof(def));
  soul_fill_default_pairs();
  ok &= SOUL_WRITE(pairs, default_pairs, sizeof(default_pairs));
  ok &= soul_lp_defaults();
  const uint8_t off = 0;
  ok &= SOUL_WRITE(tournament, &off, 1);
  const uint16_t size = sizeof(soul_settings_t);
  const uint16_t version = SOUL_SETTINGS_VERSION;
  const uint32_t magic = SOUL_MAGIC;
  ok &= SOUL_WRITE(size, &size, sizeof(size));
  ok &= SOUL_WRITE(version, &version, sizeof(version));
  // Magic last: a reset cut short by a power loss is redone at the next boot
  ok &= SOUL_WRITE(magic, &magic, sizeof(magic));
  soul_load_pairs();
  return ok;
}

// Quick Stop and Multi-tap of the current profile start over before its
// tables change
static void soul_profile_changing(uint8_t profile) {
  if (profile == eeconfig->current_profile && soul_layout_reset())
    hid_send_reports();
}

bool soul_profile_copy(uint8_t from, uint8_t to) {
  if (from >= NUM_PROFILES || to >= NUM_PROFILES)
    return false;
  if (from == to)
    return true;
  soul_profile_changing(to);
  bool ok = true;
  ok &= SOUL_WRITE(keys[to], soul_settings->keys[from],
                   sizeof(soul_settings->keys[from]));
  ok &= SOUL_WRITE(lowest[to], &soul_settings->lowest[from], 1);
  ok &= SOUL_WRITE(qstop[to], &soul_settings->qstop[from], 1);
  ok &= SOUL_WRITE(qstop_ms[to], &soul_settings->qstop_ms[from], 1);
  ok &= SOUL_WRITE(multi[to], soul_settings->multi[from],
                   sizeof(soul_settings->multi[from]));
  return ok;
}

bool soul_profile_reset(uint8_t profile) {
  static const soul_key_t def = SOUL_KEY_DEFAULT;
  if (profile >= NUM_PROFILES)
    return false;
  soul_profile_changing(profile);
  bool ok = true;
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    ok &= SOUL_WRITE(keys[profile][i], &def, sizeof(def));
  const uint8_t off = 0, ms = SOUL_QSTOP_DEFAULT_MS;
  ok &= SOUL_WRITE(lowest[profile], &off, 1);
  ok &= SOUL_WRITE(qstop[profile], &off, 1);
  ok &= SOUL_WRITE(qstop_ms[profile], &ms, 1);
  soul_multi_t none[SOUL_NUM_MULTI];
  memset(none, 255, sizeof(none));
  ok &= SOUL_WRITE(multi[profile], none, sizeof(none));
  return ok;
}

// Least Intent Trigger speed (units/ms) and intent point: below them sensor
// noise at rest fires the key (speed 1 and point 1 gave 2,878 presses in
// 10 s nobody made). The intent point also stays 2 past the top dead zone.
#define SOUL_IT_SPEED_MIN 3
#define SOUL_IT_POINT_MIN 4
#define SOUL_IT_POINT_PAST_DZ 2
// The dead zones together never cover more of the travel than this
#define SOUL_DZ_MAX_SUM 200

/**
 * @brief Bring a key's settings into range (docs/PROTOCOL.md, "Value checks")
 *
 * Unknown flag bits dropped, Intent Trigger speed at least 3, intent point
 * at least 4 and 2 past the top dead zone.
 *
 * @param k Key settings, changed in place
 *
 * @return false (nothing changed) when the dead zones together cover more
 * than 200 of the 255 travel units
 */
static bool soul_key_fix(soul_key_t *k) {
  if ((uint32_t)k->top_dz + k->bottom_dz > SOUL_DZ_MAX_SUM)
    return false;
  k->flags &= SOUL_KEY_FLAGS;
  if (k->it_speed < SOUL_IT_SPEED_MIN)
    k->it_speed = SOUL_IT_SPEED_MIN;
  const uint32_t point =
      M_MAX(SOUL_IT_POINT_MIN, (uint32_t)k->top_dz + SOUL_IT_POINT_PAST_DZ);
  if (k->it_point < point)
    k->it_point = (uint8_t)point;
  return true;
}

/**
 * @brief Put right the stored values a damaged entry (a power loss in the
 * middle of a write on an older build) or an older configurator left out of
 * range, each on its own; nothing is written when all is well
 *
 * A key that reads all 0xFF (never written: top dead zone 255 would make it
 * dead) or whose dead zones cover the travel gets the default settings.
 *
 * @return None
 */
static void soul_repair(void) {
  static const soul_key_t def = SOUL_KEY_DEFAULT;
  static const uint8_t erased[sizeof(soul_key_t)] = {0xFF, 0xFF, 0xFF,
                                                     0xFF, 0xFF, 0xFF};
  for (uint32_t p = 0; p < NUM_PROFILES; p++)
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      const soul_key_t *now = &soul_settings->keys[p][i];
      soul_key_t k = *now;
      if (memcmp(now, erased, sizeof(erased)) == 0 || !soul_key_fix(&k))
        k = def;
      if (memcmp(&k, now, sizeof(k)) != 0)
        SOUL_WRITE(keys[p][i], &k, sizeof(k));
    }

  if (soul_settings->tournament & ~SOUL_TOURNAMENT_FLAGS) {
    // Unknown bits cleared (an erased byte, 0xFF, keeps on + SOCD kept: it
    // was never written, so it is off instead)
    const uint8_t v = soul_settings->tournament == 0xFF
                          ? 0
                          : soul_settings->tournament & SOUL_TOURNAMENT_FLAGS;
    SOUL_WRITE(tournament, &v, 1);
  }

  uint8_t pairs[SOUL_NUM_PAIRS][2];
  memcpy(pairs, soul_settings->pairs, sizeof(pairs));
  for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++)
    if ((pairs[p][0] >= NUM_KEYS || pairs[p][1] >= NUM_KEYS ||
         pairs[p][0] == pairs[p][1]) &&
        !(pairs[p][0] == 255 && pairs[p][1] == 255))
      pairs[p][0] = pairs[p][1] = 255;
  if (memcmp(pairs, soul_settings->pairs, sizeof(pairs)) != 0)
    SOUL_WRITE(pairs, pairs, sizeof(pairs));

  for (uint32_t p = 0; p < NUM_PROFILES; p++) {
    const uint8_t off = 0, ms = SOUL_QSTOP_DEFAULT_MS;
    const uint8_t bits = soul_settings->qstop[p] & ((1u << SOUL_NUM_PAIRS) - 1);
    if (soul_settings->lowest[p] > 1)
      SOUL_WRITE(lowest[p], &off, 1);
    if (soul_settings->qstop[p] != bits)
      SOUL_WRITE(qstop[p], &bits, 1);
    if (!soul_settings->qstop_ms[p] ||
        soul_settings->qstop_ms[p] > SOUL_QSTOP_MAX_MS)
      SOUL_WRITE(qstop_ms[p], &ms, 1);
    for (uint32_t i = 0; i < SOUL_NUM_MULTI; i++) {
      const soul_multi_t *m = &soul_settings->multi[p][i];
      if (m->key == 255 ||
          (m->key < NUM_KEYS && m->count >= 2 && m->count <= 8 &&
           m->gap_ms >= 5 && m->gap_ms <= 50))
        continue;
      const soul_multi_t none = {255, 255, 255};
      SOUL_WRITE(multi[p][i], &none, sizeof(none));
    }
  }

  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    // Older builds learned within wider bounds: pull those values in (an
    // erased entry, all 0xFF, goes back to the defaults)
    const lp_learned_t *l = &soul_settings->learned[i];
    lp_learned_t learned = *l;
    if (learned.speed < LP_SPEED_MIN) learned.speed = LP_SPEED_MIN;
    if (learned.speed > LP_SPEED_MAX) learned.speed = LP_SPEED_MAX;
    if (learned.firm < LP_FIRM_MIN) learned.firm = LP_FIRM_MIN;
    if (learned.firm > LP_FIRM_MAX) learned.firm = LP_FIRM_MAX;
    if (learned.rest > LP_REST_MAX) learned.rest = LP_REST_MAX;
    if (l->speed == 0xFF && l->firm == 0xFF) {
      const lp_learned_t def = LP_LEARNED_DEFAULT;
      learned = def;
    }
    if (memcmp(&learned, l, sizeof(learned)) != 0)
      SOUL_WRITE(learned[i], &learned, sizeof(learned));
  }
}

void soul_init(void) {
  soul_settings = (const soul_settings_t *)&wl_cache[SOUL_SETTINGS_OFFSET];
  kp_init(&soul_kp);
  if (soul_settings->magic == SOUL_MAGIC && soul_settings->version == 1 &&
      soul_settings->size == offsetof(soul_settings_t, lowest)) {
    // Settings from 2.05 or older: keep them, add Lowest point mode (off).
    // Size and version last, so a cut-short update is redone at next boot.
    soul_lp_defaults();
    const uint8_t off = 0;
    SOUL_WRITE(tournament, &off, 1);
    const uint16_t size = sizeof(soul_settings_t);
    const uint16_t version = SOUL_SETTINGS_VERSION;
    SOUL_WRITE(size, &size, sizeof(size));
    SOUL_WRITE(version, &version, sizeof(version));
  }
  if (soul_settings->magic == SOUL_MAGIC && soul_settings->version == 2 &&
      soul_settings->size == offsetof(soul_settings_t, tournament)) {
    // Settings from 2.06: keep them, add Tournament mode (off). Size and
    // version last, so a cut-short update is redone at next boot.
    const uint8_t off = 0;
    SOUL_WRITE(tournament, &off, 1);
    const uint16_t size = sizeof(soul_settings_t);
    const uint16_t version = SOUL_SETTINGS_VERSION;
    SOUL_WRITE(size, &size, sizeof(size));
    SOUL_WRITE(version, &version, sizeof(version));
  }
  if (soul_settings->magic != SOUL_MAGIC ||
      soul_settings->version != SOUL_SETTINGS_VERSION ||
      soul_settings->size != sizeof(soul_settings_t))
    soul_reset();
  soul_repair();
  soul_load_pairs();
  soul_lp_load();
}

//--------------------------------------------------------------------+
// Lowest point mode
//--------------------------------------------------------------------+

bool soul_lowest_on(void) {
  return soul_settings->lowest[eeconfig->current_profile] == 1;
}

//--------------------------------------------------------------------+
// Tournament mode: every key sends only its own press and release. SOCD
// (Null Bind), Full press (DKS) and macros act as plain keys, Quick Stop and
// Multi-tap stop. Rapid Trigger, Intent Trigger, Ultra Click and Lowest point
// mode stay: each still turns one key's own movement into its own press.
//--------------------------------------------------------------------+

bool soul_tournament_on(void) {
  return soul_settings->tournament & SOUL_TOURNAMENT_ON;
}

bool soul_tournament_keeps_socd(void) {
  return (soul_settings->tournament & SOUL_TOURNAMENT_FLAGS) ==
         SOUL_TOURNAMENT_FLAGS;
}

uint8_t soul_tournament_flags(void) {
  return soul_settings->tournament & SOUL_TOURNAMENT_FLAGS;
}

bool soul_tournament_set_flags(uint8_t flags) {
  if (flags & ~SOUL_TOURNAMENT_FLAGS)
    return false;
  if (soul_settings->tournament == flags)
    return true;
  // Let go of everything first: a held SOCD or Full press key would
  // otherwise keep what it sent under the old rules
  layout_release_all();
  return SOUL_WRITE(tournament, &flags, 1);
}

bool soul_tournament_set(bool on) {
  // The Tournament mode key: on / off, the SOCD choice stays
  const uint8_t keep = soul_tournament_flags() & SOUL_TOURNAMENT_KEEP_SOCD;
  return soul_tournament_set_flags(keep | (on ? SOUL_TOURNAMENT_ON : 0));
}

// Learned values are saved once the keys have been still this long, and at
// most this often, so the settings flash is written rarely and never while
// you are playing (a flash clean-up stops the keyboard for a moment)
#define LP_SAVE_IDLE_US 3000000u
#define LP_SAVE_EVERY_US 120000000u

static bool soul_lp_save(void) {
  bool ok = true;
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    if (memcmp(&soul_lp_learned[i], &soul_settings->learned[i],
               sizeof(lp_learned_t)) != 0)
      ok &= SOUL_WRITE(learned[i], &soul_lp_learned[i], sizeof(lp_learned_t));
  return ok;
}

void soul_lp_task(uint32_t now_us, bool active) {
  static uint32_t last_active_us, last_save_us;
  // Latched once each wait is over, so a long wait cannot look short again
  // when the 32-bit microsecond clock wraps (every 71.6 min)
  static bool idle, may_save = true;
  // Called every scan: also keeps Key Print's recording time
  kp_tick(&soul_kp, now_us);
  if (!may_save && now_us - last_save_us >= LP_SAVE_EVERY_US)
    may_save = true;
  if (active) {
    // A key down or moving down fast
    last_active_us = now_us;
    idle = false;
    return;
  }
  if (!idle && now_us - last_active_us >= LP_SAVE_IDLE_US)
    idle = true;
  if (!soul_lp_dirty || !idle || !may_save)
    return;
  may_save = false;
  last_save_us = now_us;
  soul_lp_dirty = false;
  soul_lp_save();
}
//--------------------------------------------------------------------+
// Quick Stop: let go of one key of a pair (A of A/D) after holding it, with
// the other one up, and the keyboard taps the other key for a moment, which
// stops you dead (the counter-strafe, done for you)
//--------------------------------------------------------------------+

static struct {
  bool on;
  uint8_t keycode;
  uint8_t tapped;   // the key whose keycode is being tapped
  uint8_t released; // the key that was let go
  uint32_t until_us;
} qs[SOUL_NUM_PAIRS];
static bool qs_down[SOUL_NUM_PAIRS][2];
static uint32_t qs_since[SOUL_NUM_PAIRS][2];
uint16_t soul_qstop_count;

/**
 * @brief End a Quick Stop tap now
 *
 * The tapped keycode is taken out of the report unless the layout holds it
 * (the key pressed for real, or the side a SOCD lets through).
 *
 * @param p Pair slot
 *
 * @return true if the report changed
 */
static bool soul_qstop_end(uint32_t p) {
  bool changed = false;
  if (qs[p].on) {
    if (!layout_keycode_held(qs[p].keycode))
      hid_keycode_remove(qs[p].keycode);
    qs[p].on = false;
    changed = true;
  }
  return changed;
}

static bool soul_qstop_reset(void) {
  bool changed = false;
  for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++) {
    changed |= soul_qstop_end(p);
    qs_down[p][0] = qs_down[p][1] = false;
  }
  return changed;
}

static bool soul_qstop_task(void) {
  const uint8_t prof = eeconfig->current_profile;
  const uint8_t mask = soul_settings->qstop[prof];
  const uint32_t now = soul_now_us();
  bool changed = false;
  for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++) {
    const uint8_t k[2] = {soul_settings->pairs[p][0], soul_settings->pairs[p][1]};
    // Ends after its time, or at once when the let-go key comes back down;
    // a tapped key you are now holding yourself stays down
    if (qs[p].on && ((int32_t)(now - qs[p].until_us) >= 0 ||
                     key_matrix[qs[p].released].is_pressed))
      changed |= soul_qstop_end(p);
    if (k[0] >= NUM_KEYS || k[1] >= NUM_KEYS) {
      qs_down[p][0] = qs_down[p][1] = false;
      continue;
    }
    bool down[2];
    for (uint32_t i = 0; i < 2; i++) {
      down[i] = key_matrix[k[i]].is_pressed;
      if (down[i] && !qs_down[p][i])
        qs_since[p][i] = now;
    }
    for (uint32_t i = 0; i < 2; i++) {
      const uint32_t o = 1 - i;
      if ((mask & (1u << p)) && !qs[p].on && qs_down[p][i] && !down[i] &&
          !down[o] && now - qs_since[p][i] >= SOUL_QSTOP_HELD_US &&
          layout_current_layer() == 0) {
        // What the other key sends, WASD swap included. A key with an
        // advanced key other than its SOCD (Null Bind) does not send its
        // keycode, so it gets no stop.
        const uint8_t ak = layout_advanced_key_type(0, k[o]);
        const uint8_t kc = layout_key_output(k[o]);
        if ((ak == AK_TYPE_NONE || ak == AK_TYPE_NULL_BIND) &&
            KC_A <= kc && kc <= KC_RIGHT_GUI) {
          uint32_t ms = soul_settings->qstop_ms[prof];
          ms = ms ? M_MIN(ms, SOUL_QSTOP_MAX_MS) : SOUL_QSTOP_DEFAULT_MS;
          hid_keycode_add(kc);
          qs[p].on = true;
          qs[p].keycode = kc;
          qs[p].tapped = k[o];
          qs[p].released = k[i];
          qs[p].until_us = now + ms * 1000u;
          soul_qstop_count++;
          changed = true;
        }
      }
    }
    qs_down[p][0] = down[0];
    qs_down[p][1] = down[1];
  }
  return changed;
}

//--------------------------------------------------------------------+
// Multi-tap: one press of the key sends it several times (picking up loot).
// The key's own press is the first; the extra ones follow `gap_ms` apart
// whether the key is still held or not, and it ends as the key really is.
// Only plain keys: a key with an advanced key on the base layer (a SOCD pair
// key, Dynamic Keystroke, ...) gets no Multi-tap.
//--------------------------------------------------------------------+

static struct {
  bool on;
  bool down;     // what this sends now
  uint8_t key;
  uint8_t keycode;
  uint8_t left;  // changes still to send (an up and a down per extra press)
  uint8_t gap_ms;
  uint32_t next_us;
} mt[SOUL_NUM_MULTI];
static bool mt_was[SOUL_NUM_MULTI];

/**
 * @brief End a Multi-tap now, leaving its keycode as the layout has it
 *
 * @param i Multi-tap slot
 *
 * @return true if the report changed
 */
static bool soul_multi_end(uint32_t i) {
  if (!mt[i].on)
    return false;
  if (layout_keycode_held(mt[i].keycode)) {
    if (!mt[i].down)
      hid_keycode_add(mt[i].keycode);
  } else if (mt[i].down)
    hid_keycode_remove(mt[i].keycode);
  mt[i].on = false;
  return true;
}

static bool soul_multi_reset(void) {
  bool changed = false;
  for (uint32_t i = 0; i < SOUL_NUM_MULTI; i++) {
    changed |= soul_multi_end(i);
    // A key held now needs a new press to start one
    mt_was[i] = true;
  }
  return changed;
}

static bool soul_multi_task(void) {
  const uint8_t prof = eeconfig->current_profile;
  const uint32_t now = soul_now_us();
  bool changed = false;
  for (uint32_t i = 0; i < SOUL_NUM_MULTI; i++) {
    const soul_multi_t *m = &soul_settings->multi[prof][i];
    const bool used = m->key < NUM_KEYS && m->count >= 2 && m->count <= 8;
    const bool pressed = used && key_matrix[m->key].is_pressed;
    if (mt[i].on && (int32_t)(now - mt[i].next_us) >= 0) {
      if (mt[i].left) {
        mt[i].down = !mt[i].down;
        if (mt[i].down)
          hid_keycode_add(mt[i].keycode);
        else
          hid_keycode_remove(mt[i].keycode);
        mt[i].left--;
        mt[i].next_us = now + mt[i].gap_ms * 1000u;
        changed = true;
      } else
        // Done: leave the key as it really is
        changed |= soul_multi_end(i);
    }
    if (used && pressed && !mt_was[i] && !mt[i].on &&
        layout_current_layer() == 0 &&
        layout_advanced_key_type(0, m->key) == AK_TYPE_NONE) {
      // The keycode the layout registered for this press (WASD swap
      // included); none when the press was not taken (key lock, gamepad)
      const uint8_t kc = layout_active_keycode(m->key);
      if (KC_A <= kc && kc <= KC_RIGHT_GUI) {
        mt[i].on = true;
        mt[i].down = true; // the key's own press
        mt[i].key = m->key;
        mt[i].keycode = kc;
        mt[i].left = (uint8_t)((m->count - 1) * 2);
        mt[i].gap_ms = (uint8_t)M_MIN(M_MAX(m->gap_ms, 5), 50);
        mt[i].next_us = now + mt[i].gap_ms * 1000u;
      }
    }
    mt_was[i] = pressed;
  }
  return changed;
}

bool soul_layout_reset(void) {
  bool changed = soul_qstop_reset();
  changed |= soul_multi_reset();
  return changed;
}

bool soul_layout_task(void) {
  if (soul_tournament_on())
    return soul_layout_reset();
  bool changed = soul_qstop_task();
  changed |= soul_multi_task();
  return changed;
}

//--------------------------------------------------------------------+
// Commands
//--------------------------------------------------------------------+

enum {
  SOUL_CMD_INFO = 0xC0,
  SOUL_CMD_GET_KEYS,
  SOUL_CMD_SET_KEYS,
  SOUL_CMD_KEY_PRINT,
  SOUL_CMD_KP_STATS,
  SOUL_CMD_KP_SUGGEST,
  SOUL_CMD_KP_APPLY,
  SOUL_CMD_PAIRS,
  SOUL_CMD_RESET,
  SOUL_CMD_APPLY_SOCD,
  SOUL_CMD_LIVE,
  SOUL_CMD_SOCD_STATE,
  SOUL_CMD_SOCD_SET,
  SOUL_CMD_SOCD_LIST,
  SOUL_CMD_BOARD,
  SOUL_CMD_LP_GET,   // 0xCF
  SOUL_CMD_LP_SET,   // 0xD0
  SOUL_CMD_LP_RESET, // 0xD1
  SOUL_CMD_QSTOP,    // 0xD2
  SOUL_CMD_UNFIRED,  // 0xD3
  SOUL_CMD_MULTI,    // 0xD4
  SOUL_CMD_TOURNAMENT, // 0xD5
};

// Switch the active profile (2.08; used by the app's game watcher)
#define SOUL_CMD_SET_PROFILE 0xB0

#define UNFIRED_PER_PACKET 15

#define LP_PER_PACKET 8

#define BOARD_PER_PACKET 56

#define KEYS_PER_PACKET 10
#define STATS_PER_PACKET 6
#define SUGGEST_PER_PACKET 6
#define LIVE_PER_PACKET 31

static void put16(uint8_t *p, uint32_t v) {
  v = v > 0xFFFF ? 0xFFFF : v;
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
}

//--------------------------------------------------------------------+
// SOCD = libhmk Null Bind on the base layer
//--------------------------------------------------------------------+

// SOCD priorities as the app sends them (0-2 are also Key Print's advice)
enum {
  SOCD_OFF = 0,
  SOCD_LAST = 1,   // last input wins
  SOCD_DEEPER = 2, // the key pressed further wins
  SOCD_FIRST = 3,  // the first key of the pair always wins
  SOCD_SECOND = 4, // the second key of the pair always wins
  SOCD_NEUTRAL = 5, // both pressed = neither
  SOCD_OTHER = 6,  // (state only) a behaviour this app does not offer
};

// Results of a SOCD write
enum {
  SOCD_OK = 0,
  SOCD_IN_OTHER_PAIR = 1, // a key is already in another SOCD pair
  SOCD_IN_OTHER_AK = 2,   // a key already has another advanced key
  SOCD_NO_SLOT = 3,       // every advanced key slot is in use
  SOCD_BAD = 4,
};

static uint8_t socd_from_behavior(uint8_t behavior) {
  switch (behavior) {
  case NB_BEHAVIOR_LAST:
    return SOCD_LAST;
  case NB_BEHAVIOR_DISTANCE:
    return SOCD_DEEPER;
  case NB_BEHAVIOR_PRIMARY:
    return SOCD_FIRST;
  case NB_BEHAVIOR_SECONDARY:
    return SOCD_SECOND;
  case NB_BEHAVIOR_NEUTRAL:
    return SOCD_NEUTRAL;
  default:
    return SOCD_OTHER;
  }
}

static uint8_t socd_to_behavior(uint8_t mode) {
  return mode == SOCD_DEEPER    ? NB_BEHAVIOR_DISTANCE
         : mode == SOCD_FIRST   ? NB_BEHAVIOR_PRIMARY
         : mode == SOCD_SECOND  ? NB_BEHAVIOR_SECONDARY
         : mode == SOCD_NEUTRAL ? NB_BEHAVIOR_NEUTRAL
                                : NB_BEHAVIOR_LAST;
}

static bool ak_uses(const advanced_key_t *ak, uint8_t key) {
  return ak->key == key ||
         (ak->type == AK_TYPE_NULL_BIND && ak->null_bind.secondary_key == key);
}

static bool ak_is_pair(const advanced_key_t *ak, uint8_t a, uint8_t b) {
  return ak->type == AK_TYPE_NULL_BIND && ak->layer == 0 &&
         ((ak->key == a && ak->null_bind.secondary_key == b) ||
          (ak->key == b && ak->null_bind.secondary_key == a));
}

// Write (or with SOCD_OFF remove) the SOCD for keys a and b in a profile. The
// first key is the Null Bind's primary key. A key can only be in one advanced
// key per layer: with `replace` other SOCD pairs using a or b are removed,
// else they are reported in `clash` and nothing changes. Other advanced keys
// (tap-hold, macros...) on a or b are never touched.
static uint8_t soul_write_socd(uint8_t profile, uint8_t a, uint8_t b,
                               uint8_t mode, bool replace, uint8_t clash[2]) {
  if (profile >= NUM_PROFILES || a >= NUM_KEYS || b >= NUM_KEYS || a == b ||
      mode > SOCD_NEUTRAL)
    return SOCD_BAD;
  const advanced_key_t *aks = eeconfig->profiles[profile].advanced_keys;
  uint32_t idx = NUM_ADVANCED_KEYS, free_idx = NUM_ADVANCED_KEYS;
  uint32_t n_remove = 0;
  uint8_t remove[NUM_ADVANCED_KEYS];
  for (uint32_t i = 0; i < NUM_ADVANCED_KEYS; i++) {
    const advanced_key_t *ak = &aks[i];
    if (ak->type == AK_TYPE_NONE) {
      if (free_idx == NUM_ADVANCED_KEYS)
        free_idx = i;
      continue;
    }
    if (ak_is_pair(ak, a, b)) {
      idx = i;
      continue;
    }
    // Removing a pair never touches anything else
    if (mode == SOCD_OFF || ak->layer != 0 ||
        !(ak_uses(ak, a) || ak_uses(ak, b)))
      continue;
    if (ak->type != AK_TYPE_NULL_BIND) {
      clash[0] = ak->key;
      clash[1] = 255;
      return SOCD_IN_OTHER_AK;
    }
    if (!replace) {
      clash[0] = ak->key;
      clash[1] = ak->null_bind.secondary_key;
      return SOCD_IN_OTHER_PAIR;
    }
    remove[n_remove++] = (uint8_t)i;
  }
  if (mode != SOCD_OFF && idx == NUM_ADVANCED_KEYS) {
    idx = free_idx;
    if (idx == NUM_ADVANCED_KEYS && n_remove)
      idx = remove[--n_remove]; // reuse a slot we are clearing anyway
    if (idx == NUM_ADVANCED_KEYS)
      return SOCD_NO_SLOT;
  }

  const bool current = profile == eeconfig->current_profile;
  if (current)
    advanced_key_clear();
  bool ok = true;
  advanced_key_t ak;
  memset(&ak, 0, sizeof(ak));
  for (uint32_t i = 0; i < n_remove; i++)
    ok &= EECONFIG_WRITE_N(profiles[profile].advanced_keys[remove[i]], &ak,
                           sizeof(ak));
  if (idx < NUM_ADVANCED_KEYS) {
    if (mode != SOCD_OFF) {
      ak.layer = 0;
      ak.key = a;
      ak.type = AK_TYPE_NULL_BIND;
      ak.null_bind.secondary_key = b;
      ak.null_bind.behavior = socd_to_behavior(mode);
      ak.null_bind.bottom_out_point = 0;
    }
    ok &= EECONFIG_WRITE_N(profiles[profile].advanced_keys[idx], &ak,
                           sizeof(ak));
  }
  if (current)
    layout_load_advanced_keys();
  return ok ? SOCD_OK : SOCD_BAD;
}

// SOCD for a Key Print pair slot, from Key Print's advice or a given mode
static bool soul_apply_socd(uint8_t profile, uint8_t slot, uint8_t mode,
                            uint8_t *written) {
  if (profile >= NUM_PROFILES || slot >= SOUL_NUM_PAIRS)
    return false;
  if (mode == KP_SOCD_UNKNOWN) {
    mode = kp_pair_socd(&soul_kp.pairs[slot]);
    if (mode == KP_SOCD_UNKNOWN)
      return false; // not enough recorded yet
  }
  uint8_t clash[2];
  if (soul_write_socd(profile, soul_settings->pairs[slot][0],
                      soul_settings->pairs[slot][1], mode, false,
                      clash) != SOCD_OK)
    return false;
  *written = mode;
  return true;
}

bool soul_command(const uint8_t *in, uint8_t *out, bool *handled) {
  *handled = true;
  switch (in[0]) {
  case SOUL_CMD_INFO: {
    // [1..4] "SOUL" [5] settings version [6] keys [7] profiles [8] pairs
    // [9] Key Print running [10..13] Key Print seconds [14..15] bump guard
    // trips [16] bump guard active [17] Ultra Click point [18..19] travel um
    memcpy(&out[1], "SOUL", 4);
    out[5] = SOUL_SETTINGS_VERSION;
    out[6] = NUM_KEYS;
    out[7] = NUM_PROFILES;
    out[8] = SOUL_NUM_PAIRS;
    out[9] = soul_kp.running;
    // (kept in ms by kp_tick: does not wrap like the microsecond clock)
    kp_tick(&soul_kp, soul_now_us());
    const uint32_t secs = kp_elapsed_s(&soul_kp);
    memcpy(&out[10], &secs, 4);
    put16(&out[14], soul_bump.trips);
    out[16] = soul_bump.active;
    out[17] = SOUL_ULTRA_POINT;
    put16(&out[18], SOUL_TRAVEL_UM);
    // [20] 1 = generic V1 build whose keys come from the board block (0xCE),
    // 2 = Soul AT32, wiring from the key finder (0xD8..0xDF)
#if defined(SOUL_AT32_UNIVERSAL)
    out[20] = 2;
#elif defined(SOUL_BOARD_BLOCK)
    out[20] = 1;
#else
    out[20] = 0;
#endif
    // [21] 1 = Lowest point mode (0xCF..0xD1)
    out[21] = 1;
    // [22] 1 = firmware 2.07 or newer (Tournament mode, 0xD5) [23]
    // Tournament mode flags (bit 0 on, bit 1 SOCD kept on; 2.08)
    out[22] = 1;
    out[23] = soul_tournament_flags();
    return true;
  }
  case SOUL_CMD_TOURNAMENT: {
    // in [1] 0 = read, 1 = set to [2]: flags, bit 0 on, bit 1 SOCD stays on
    // while on (2.08; other bits refused); out [1] the flags
    if (in[1] > 1)
      return false;
    if (in[1] == 1 && !soul_tournament_set_flags(in[2]))
      return false;
    out[1] = soul_tournament_flags();
    return true;
  }
  case SOUL_CMD_SET_PROFILE: {
    // in [1] profile: switches to it like the profile keys do (everything
    // held is let go first); out [1] the current profile. A profile that does
    // not exist or is not in use is refused.
    if (in[1] >= NUM_PROFILES || !layout_select_profile(in[1]))
      return false;
    out[1] = eeconfig->current_profile;
    return true;
  }
  case SOUL_CMD_GET_KEYS: {
    // in: [1] profile [2] offset; out: [1..60] up to 10 keys
    const uint8_t profile = in[1], offset = in[2];
    if (profile >= NUM_PROFILES || offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(KEYS_PER_PACKET, NUM_KEYS - offset);
    memcpy(&out[1], &soul_settings->keys[profile][offset],
           n * sizeof(soul_key_t));
    return true;
  }
  case SOUL_CMD_SET_KEYS: {
    // in: [1] profile [2] offset [3] len [4..63] keys
    const uint8_t profile = in[1], offset = in[2], len = in[3];
    if (profile >= NUM_PROFILES || offset >= NUM_KEYS ||
        len > KEYS_PER_PACKET || len > NUM_KEYS - offset)
      return false;
    soul_key_t keys[KEYS_PER_PACKET];
    memcpy(keys, &in[4], len * sizeof(soul_key_t));
    // Dead zones over 200 together refused; flags, Intent Trigger speed and
    // point brought into range (soul_key_fix)
    for (uint32_t i = 0; i < len; i++)
      if (!soul_key_fix(&keys[i]))
        return false;
    return SOUL_WRITE(keys[profile][offset], keys, len * sizeof(soul_key_t));
  }
  case SOUL_CMD_KEY_PRINT: {
    // in: [1] 0 stop (the numbers stay readable), 1 start a new recording
    if (in[1] == 0)
      kp_stop(&soul_kp);
    else if (in[1] == 1)
      kp_start(&soul_kp, soul_now_us());
    else
      return false;
    out[1] = soul_kp.running;
    return true;
  }
  case SOUL_CMD_KP_STATS: {
    // in: [1] offset; out: [1..60] up to 6 x kp_summary_t
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(STATS_PER_PACKET, NUM_KEYS - offset);
    for (uint32_t i = 0; i < n; i++)
      kp_summary(&soul_kp, (uint8_t)(offset + i),
                 (kp_summary_t *)&out[1 + i * sizeof(kp_summary_t)]);
    return true;
  }
  case SOUL_CMD_KP_SUGGEST: {
    // in: [1] offset; out: up to 6 x (ok, kp_suggestion_t)
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(SUGGEST_PER_PACKET, NUM_KEYS - offset);
    for (uint32_t i = 0; i < n; i++) {
      uint8_t *p = &out[1 + i * (1 + sizeof(kp_suggestion_t))];
      p[0] = kp_suggest(&soul_kp, (uint8_t)(offset + i),
                        (kp_suggestion_t *)&p[1]);
    }
    return true;
  }
  case SOUL_CMD_KP_APPLY: {
    // in: [1] profile [2..10] bitmap of keys (68 bits) [11] bit 0: also turn
    // Intent Trigger on, bit 1: also the dead zones, bit 2: Ultra Click on
    // where Key Print says it suits the key (and off where it does not);
    // out: [1] keys changed. Writes each picked key's suggested actuation (the
    // firm point), Rapid Trigger and Intent Trigger numbers; keys without
    // enough strokes are left alone.
    const uint8_t profile = in[1];
    if (profile >= NUM_PROFILES)
      return false;
    uint8_t changed = 0;
    bool ok = true;
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      if (!(in[2 + i / 8] & (1u << (i % 8))))
        continue;
      kp_suggestion_t s;
      if (!kp_suggest(&soul_kp, (uint8_t)i, &s))
        continue;
      actuation_t a = eeconfig->profiles[profile].actuation_map[i];
      a.actuation_point = s.actuation;
      a.rt_down = s.rt_down;
      a.rt_up = s.rt_up;
      eeconfig_actuation_fix(&a);
      ok &= EECONFIG_WRITE(profiles[profile].actuation_map[i], &a);
      soul_key_t k = soul_settings->keys[profile][i];
      k.it_speed = s.it_speed;
      k.it_point = s.it_point;
      k.it_lift = s.it_lift;
      if (in[11] & 1)
        k.flags |= SOUL_KEY_INTENT;
      if (in[11] & 2) {
        k.top_dz = s.top_dz;
        k.bottom_dz = s.bottom_dz;
      }
      if (in[11] & 4) {
        if (s.flags & KP_SUGGEST_ULTRA_OK)
          k.flags |= SOUL_KEY_ULTRA;
        else
          k.flags &= (uint8_t)~SOUL_KEY_ULTRA;
      }
      if (!soul_key_fix(&k)) {
        // Dead zones that cover the travel together: left as they were
        k.top_dz = soul_settings->keys[profile][i].top_dz;
        k.bottom_dz = soul_settings->keys[profile][i].bottom_dz;
        soul_key_fix(&k);
      }
      ok &= SOUL_WRITE(keys[profile][i], &k, sizeof(k));
      changed++;
    }
    out[1] = changed;
    return ok;
  }
  case SOUL_CMD_PAIRS: {
    // in: [1] 0 get, 1 set; [2..9] 4 x (a, b) when setting
    // out: 4 x [a, b, changes(2), overlaps(2), avg overlap ms(2), avg gap ms(2),
    //           SOCD advice (KP_SOCD_*)]
    if (in[1] == 1) {
      uint8_t pairs[SOUL_NUM_PAIRS][2];
      memcpy(pairs, &in[2], sizeof(pairs));
      for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++)
        if ((pairs[p][0] >= NUM_KEYS || pairs[p][1] >= NUM_KEYS ||
             pairs[p][0] == pairs[p][1]) &&
            !(pairs[p][0] == 255 && pairs[p][1] == 255))
          return false;
      // Quick Stop follows the pair slots: start over with the new keys
      if (soul_qstop_reset())
        hid_send_reports();
      if (!SOUL_WRITE(pairs, pairs, sizeof(pairs)))
        return false;
      soul_load_pairs();
    } else if (in[1] != 0)
      return false;
    for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++) {
      const kp_pair_t *pr = &soul_kp.pairs[p];
      uint8_t *o = &out[1 + p * 11];
      o[0] = pr->a;
      o[1] = pr->b;
      put16(&o[2], pr->changes);
      put16(&o[4], pr->overlaps);
      put16(&o[6], pr->overlaps ? pr->sum_overlap_ms / pr->overlaps : 0);
      const uint32_t gaps = pr->changes - pr->overlaps;
      put16(&o[8], gaps ? pr->sum_gap_ms / gaps : 0);
      o[10] = kp_pair_socd(pr);
    }
    return true;
  }
  case SOUL_CMD_RESET:
    return soul_reset();
  case SOUL_CMD_APPLY_SOCD:
    // in: [1] profile [2] pair slot [3] KP_SOCD_NONE / LAST / DEEPER, or
    // KP_SOCD_UNKNOWN = use Key Print's advice; out: [1] what was written
    return soul_apply_socd(in[1], in[2], in[3], &out[1]);
  case SOUL_CMD_SOCD_STATE: {
    // in: [1] profile; out: per Key Print pair [2 x key, SOCD on the keyboard
    // now: SOCD_OFF..SOCD_OTHER]
    const uint8_t profile = in[1];
    if (profile >= NUM_PROFILES)
      return false;
    const advanced_key_t *aks = eeconfig->profiles[profile].advanced_keys;
    for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++) {
      const uint8_t a = soul_settings->pairs[p][0];
      const uint8_t b = soul_settings->pairs[p][1];
      uint8_t state = SOCD_OFF;
      for (uint32_t i = 0; a < NUM_KEYS && b < NUM_KEYS && i < NUM_ADVANCED_KEYS; i++)
        if (ak_is_pair(&aks[i], a, b)) {
          state = socd_from_behavior(aks[i].null_bind.behavior);
          // stored the other way round: first / second key swap
          if (aks[i].key == b && (state == SOCD_FIRST || state == SOCD_SECOND))
            state = state == SOCD_FIRST ? SOCD_SECOND : SOCD_FIRST;
          break;
        }
      out[1 + p * 3] = a;
      out[2 + p * 3] = b;
      out[3 + p * 3] = state;
    }
    return true;
  }
  case SOUL_CMD_SOCD_SET:
    // in: [1] profile [2] first key [3] second key [4] SOCD_OFF..SOCD_NEUTRAL
    // [5] 1 = take a or b out of any other SOCD pair
    // out: [1] result [2..3] the clashing pair (or key, 255)
    out[2] = out[3] = 255;
    out[1] = soul_write_socd(in[1], in[2], in[3], in[4], in[5] == 1, &out[2]);
    return true;
  case SOUL_CMD_SOCD_LIST: {
    // in: [1] profile [2] offset; out: [1] pairs in all [2] in this packet,
    // then up to 20 x (first key, second key, SOCD mode), base layer only
    const uint8_t profile = in[1], offset = in[2];
    if (profile >= NUM_PROFILES)
      return false;
    const advanced_key_t *aks = eeconfig->profiles[profile].advanced_keys;
    uint8_t total = 0, n = 0;
    for (uint32_t i = 0; i < NUM_ADVANCED_KEYS; i++) {
      if (aks[i].type != AK_TYPE_NULL_BIND || aks[i].layer != 0)
        continue;
      if (total >= offset && n < 20) {
        out[3 + n * 3] = aks[i].key;
        out[4 + n * 3] = aks[i].null_bind.secondary_key;
        out[5 + n * 3] = socd_from_behavior(aks[i].null_bind.behavior);
        n++;
      }
      total++;
    }
    out[1] = total;
    out[2] = n;
    return true;
  }
  case SOUL_CMD_LIVE: {
    // in: [1] offset; out: up to 31 x [travel after dead zones, state bits:
    // 0 pressed, 1 fired by Intent Trigger, 2 moving fast, 3 bump guard]
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(LIVE_PER_PACKET, NUM_KEYS - offset);
    for (uint32_t i = 0; i < n; i++) {
      const uint32_t k = offset + i;
      out[1 + i * 2] = key_matrix[k].distance;
      out[2 + i * 2] = (uint8_t)(key_matrix[k].is_pressed |
                                 (intent_state[k].pressed && intent_state[k].by_intent) << 1 |
                                 intent_state[k].fast << 2 | soul_bump.active << 3);
    }
    return true;
  }
  case SOUL_CMD_LP_GET: {
    // in: [1] offset; out: [1] Lowest point mode on, bit per profile
    // [2] current profile [3] keys in this packet, then up to 8 x 7 bytes:
    // speed limit, firm point, rest (top dead zone), presses (2), misclicks (2)
    // (presses and misclicks count since power-up)
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    uint8_t bits = 0;
    for (uint32_t p = 0; p < NUM_PROFILES; p++)
      if (soul_settings->lowest[p] == 1)
        bits |= (uint8_t)(1u << p);
    out[1] = bits;
    out[2] = eeconfig->current_profile;
    const uint32_t n = M_MIN(LP_PER_PACKET, NUM_KEYS - offset);
    out[3] = (uint8_t)n;
    for (uint32_t i = 0; i < n; i++) {
      const uint32_t k = offset + i;
      uint8_t *o = &out[4 + i * 7];
      o[0] = soul_lp_learned[k].speed;
      o[1] = soul_lp_learned[k].firm;
      o[2] = soul_lp_learned[k].rest;
      put16(&o[3], soul_lp_keys[k].presses);
      put16(&o[5], soul_lp_keys[k].misclicks);
    }
    return true;
  }
  case SOUL_CMD_LP_SET: {
    // in: [1] profile [2] 0 off, 1 on; out: [1] bit per profile
    const uint8_t profile = in[1], on = in[2];
    if (profile >= NUM_PROFILES || on > 1)
      return false;
    if (!SOUL_WRITE(lowest[profile], &on, 1))
      return false;
    uint8_t bits = 0;
    for (uint32_t p = 0; p < NUM_PROFILES; p++)
      if (soul_settings->lowest[p] == 1)
        bits |= (uint8_t)(1u << p);
    out[1] = bits;
    return true;
  }
  case SOUL_CMD_LP_RESET: {
    // in: [1] key, or 255 = every key. Forgets what was learned (and saves)
    const uint8_t key = in[1];
    if (key != 255 && key >= NUM_KEYS)
      return false;
    for (uint32_t i = 0; i < NUM_KEYS; i++)
      if (key == 255 || key == i)
        lp_reset_key(&soul_lp_keys[i], &soul_lp_learned[i]);
    soul_lp_dirty = false;
    return soul_lp_save();
  }
  case SOUL_CMD_QSTOP: {
    // in: [1] profile [2] 0 get, 1 set [3] bit per Key Print pair slot
    // [4] tap length ms (1-150); out: [1] bits [2] ms [3..4] stops done
    // since power-up
    const uint8_t profile = in[1];
    if (profile >= NUM_PROFILES || in[2] > 1)
      return false;
    if (in[2] == 1) {
      if (in[3] >> SOUL_NUM_PAIRS || !in[4] || in[4] > SOUL_QSTOP_MAX_MS)
        return false;
      if (!SOUL_WRITE(qstop[profile], &in[3], 1) ||
          !SOUL_WRITE(qstop_ms[profile], &in[4], 1))
        return false;
    }
    out[1] = soul_settings->qstop[profile];
    out[2] = soul_settings->qstop_ms[profile];
    put16(&out[3], soul_qstop_count);
    return true;
  }
  case SOUL_CMD_MULTI: {
    // in: [1] profile [2] 0 get, 1 set [3..14] 4 x (key, count, gap ms),
    // key 255 = unused; out: [1..12] the same
    const uint8_t profile = in[1];
    if (profile >= NUM_PROFILES || in[2] > 1)
      return false;
    if (in[2] == 1) {
      soul_multi_t m[SOUL_NUM_MULTI];
      memcpy(m, &in[3], sizeof(m));
      for (uint32_t i = 0; i < SOUL_NUM_MULTI; i++) {
        if (m[i].key == 255)
          continue;
        if (m[i].key >= NUM_KEYS || m[i].count < 2 || m[i].count > 8 ||
            m[i].gap_ms < 5 || m[i].gap_ms > 50)
          return false;
        for (uint32_t j = 0; j < i; j++)
          if (m[j].key == m[i].key)
            return false;
      }
      if (profile == eeconfig->current_profile && soul_multi_reset())
        hid_send_reports();
      if (!SOUL_WRITE(multi[profile], m, sizeof(m)))
        return false;
    }
    memcpy(&out[1], soul_settings->multi[profile], sizeof(soul_multi_t) * SOUL_NUM_MULTI);
    return true;
  }
  case SOUL_CMD_UNFIRED: {
    // in: [1] offset; out: up to 15 x kp_unfired_t (Key Print strokes that
    // never fired: count, deepest, average depth)
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(UNFIRED_PER_PACKET, NUM_KEYS - offset);
    for (uint32_t i = 0; i < n; i++)
      kp_unfired(&soul_kp, (uint8_t)(offset + i),
                 (kp_unfired_t *)&out[1 + i * sizeof(kp_unfired_t)]);
    return true;
  }
  case SOUL_CMD_BOARD: {
    // in[1..2] offset -> [1..2] block size, [3] bytes sent, [4..] the bytes
    // of the board block (include/soul_board.h). Size 0 = no block.
#if defined(SOUL_BOARD_BLOCK)
    const uint32_t size = sizeof(soul_board_t);
    const uint32_t offset = in[1] | (uint32_t)in[2] << 8;
    const uint32_t n = offset >= size ? 0 : M_MIN(size - offset, BOARD_PER_PACKET);
    put16(&out[1], size);
    out[3] = (uint8_t)n;
    memcpy(&out[4], (const uint8_t *)&soul_board + offset, n);
#else
    put16(&out[1], 0);
    out[3] = 0;
#endif
    return true;
  }
  default:
#if defined(SOUL_AT32_UNIVERSAL)
    return sa_command(in, out, handled);
#else
    *handled = false;
    return false;
#endif
  }
}

#endif
