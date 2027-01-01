/*
 * Rapid Trigger + (see soul_rtp.h).
 */
#include "soul_rtp.h"

#include <string.h>

#if SOUL_RTP

rtp_slot_t rtp_slots[SOUL_RTP_SLOTS];

// Only the first lines of rtp_step run for every reading. The rest runs once
// a millisecond for a held key, or once a press: small, not fast (the room in
// the fullest firmware files pays for the rest)
#if defined(__GNUC__) && !defined(__clang__) &&                                \
    (defined(__arm__) || defined(__riscv))
#pragma GCC push_options
#pragma GCC optimize("Os", "no-move-loop-invariants", "no-schedule-insns2")
#define RTP_COLD_OPTIONS 1
#define RTP_COLD __attribute__((noinline))
#else
#define RTP_COLD
#endif

// rtp_level's `in`: RTP_LIVE_* and
enum {
  RTP_IN_CLASSIC = 1u << 4, // the usual rules have the key pressed
  RTP_IN_BOTTOM = 1u << 5,  // the travel says "bottom"
  RTP_IN_VETO = 1u << 6,    // no pressure let-go now (a knock on the desk)
};

// A count for this key: its own noise, within the limits
static int32_t rtp_q(const rtp_slot_t *s) {
  const int32_t q = s->noise;
  return q < RTP_NOISE_MIN   ? RTP_NOISE_MIN
         : q > RTP_NOISE_MAX ? RTP_NOISE_MAX
                             : q;
}

void rtp_forget(rtp_slot_t *s) {
  const uint8_t key1 = s->key1;
  const int8_t trim = s->trim;
  // (A let-go by the off-the-floor part stands: that stem is on its way up.
  // One by the pressure part that was still being checked is taken back, or
  // the key would read up for the rest of the hold)
  const uint8_t bits =
      s->bits & (s->state == RTP_FIRED ? RTP_B_RUN : RTP_B_RUN | RTP_B_OUT);
  memset(s, 0, sizeof(*s));
  s->key1 = key1;
  s->trim = trim;
  s->bits = bits;
  s->step = RTP_STEP_FIRST;
  s->noise = RTP_NOISE_FIRST;
  s->sway = RTP_SWAY_FIRST;
}

rtp_slot_t *rtp_take(uint32_t key) {
  // key1 is a byte: key 255 would store 0 and look free
  if (key >= 255u)
    return NULL;
  rtp_slot_t *s = rtp_slot(key);
  if (!s) {
    // A free slot has key1 0
    for (uint32_t i = 0; i < SOUL_RTP_SLOTS; i++)
      if (rtp_slots[i].key1 == 0) {
        s = &rtp_slots[i];
        break;
      }
    if (s) {
      s->trim = 0;
      s->bits = 0;
      s->key1 = (uint8_t)(key + 1u);
      rtp_forget(s);
    }
  }
  return s;
}

// Back on the floor (or never off it): settle again, with a fresh history
static void rtp_land(rtp_slot_t *s) {
  s->state = RTP_LAND;
  s->settle = 0;
  s->have = 0;
  s->ms = 0;
  s->acc = 0;
  s->held = 0;
  s->bits &= (uint8_t) ~(RTP_B_FIRED | RTP_B_BACK);
}

// The stem has left the floor
static RTP_COLD void rtp_left(rtp_slot_t *s, uint16_t now, bool out) {
  s->state = RTP_OFF_FLOOR;
  s->off_at = now;
  if (out)
    s->bits |= RTP_B_OUT;
}

// A pressure let-go that was none: the key is down again, and this key gets
// stricter
static RTP_COLD void rtp_wrong(rtp_slot_t *s, uint32_t in) {
  if (s->bits & RTP_B_OUT) {
    s->bits &= (uint8_t)~RTP_B_OUT;
    if (s->wrongs < 255)
      s->wrongs++;
  }
  if (!(in & RTP_LIVE_LOCKED)) {
    s->score = (uint8_t)(s->score > RTP_WRONG ? s->score - RTP_WRONG : 0);
    s->clean = 0;
    if (s->score <= RTP_SCORE_OFF)
      s->flags &= (uint8_t)~RTP_ON;
    if (s->step < RTP_STEPS - 1)
      s->step++;
  }
  rtp_land(s);
  // (the stem never left the floor: the off-the-floor part goes on while the
  // hold settles again)
  s->bits |= RTP_B_BACK;
}

// The usual rules have let go: what this let-go teaches
static RTP_COLD void rtp_end(rtp_slot_t *s, uint32_t in, uint16_t now) {
  const int32_t q = rtp_q(s);
  // A let-go from the floor that went up fast, and is still going. The
  // reading the usual rules let go at counts too (`sum`, rtp_step): they can
  // let go within a millisecond of the stem's start, before one whole level
  // shows it, and where a key is read less than once a millisecond no level
  // ever does
  bool fast = (s->bits & RTP_B_FAST) && (uint16_t)(now - s->fast_at) <= 80u;
  if (!fast && s->prev)
    fast = (int32_t)s->sum - (int32_t)s->prev <= -RTP_FAST * q;
  if ((s->bits & RTP_B_SEEN) && fast && s->state >= RTP_HOLD) {
    const int32_t seat = s->slow;
    const int32_t e = seat - (int32_t)s->seat;
    const int32_t a = e < 0 ? -e : e;
    if (s->seat && a <= 2 * (RTP_OFF * q + (int32_t)s->spread * 16)) {
      s->odd = 0;
      s->seat = (uint16_t)((int32_t)s->seat + (e + (e < 0 ? -2 : 2)) / 4);
      const int32_t a2 = a / 8 > 255 ? 255 : a / 8; // half counts
      s->spread = (uint8_t)((3 * (int32_t)s->spread + a2 + 2) / 4);
      if (s->seats < 255)
        s->seats++;
    } else if (!s->seat || ++s->odd >= 4) {
      // The first one. Or far from what it knew (another switch, a big
      // drift, a hold in mid-air): the fourth in a row is the new seat
      if (s->seat) {
        s->score = 0;
        s->flags = 0;
      }
      s->seat = (uint16_t)seat;
      s->seats = 1;
      s->spread = 0;
      s->odd = 0;
    }
    if (s->seat && s->held) {
      int32_t sq = ((int32_t)s->held - (int32_t)s->seat) / 16;
      sq = sq < 0 ? 0 : sq > 255 ? 255 : sq;
      s->squash = (uint8_t)((3 * (int32_t)s->squash + sq + 2) / 4);
    }
    // Pressure saw it first, and it was a let-go: the stem left the floor, or
    // the usual rules let go before a whole level could show that
    if ((s->bits & RTP_B_FIRED) && s->state >= RTP_FIRED &&
        !(in & RTP_LIVE_LOCKED)) {
      uint32_t won = (uint16_t)(
          (s->state == RTP_OFF_FLOOR ? s->off_at : now) - s->fire);
      if (won >= (s->bits & RTP_B_STIFF ? RTP_LEAD_STIFF : RTP_LEAD_MIN)) {
        if (won > 255)
          won = 255;
        s->lead = (uint8_t)(s->lead ? (3u * s->lead + won + 2u) / 4u : won);
        if (s->score < RTP_SCORE_MAX)
          s->score++;
        if (s->score >= RTP_SCORE_ON)
          s->flags |= RTP_ON;
        // A long clean run: one step back towards where it started
        if (++s->clean >= RTP_CLEAN) {
          s->clean = 0;
          if (s->step > RTP_STEP_FIRST)
            s->step--;
        }
      }
    }
  }
  memset((uint8_t *)s + offsetof(rtp_slot_t, state), 0,
         offsetof(rtp_slot_t, sway_lo) - offsetof(rtp_slot_t, state));
}

// A level is full (or the press starts or ends): the rules
static RTP_COLD bool rtp_level(rtp_slot_t *s, uint32_t in, uint16_t now) {
  if (!(in & RTP_IN_CLASSIC)) {
    rtp_end(s, in, now);
    return false;
  }
  if (!(s->bits & RTP_B_RUN)) {
    // The press starts: its first reading is in (rtp_step)
    s->bits |= RTP_B_RUN;
    s->bin = now;
    return true;
  }
  const int32_t q = rtp_q(s);
  const uint16_t level = (uint16_t)(s->sum / s->n);
  s->sum = 0;
  s->n = 0;
  s->bin = (uint16_t)(s->bin + RTP_BIN);
  if ((uint16_t)(now - s->bin) >= RTP_BIN)
    s->bin = now;
  const int32_t d = s->prev ? (int32_t)level - (int32_t)s->prev : 0;
  const uint16_t before = s->prev;
  s->prev = level;

  const bool live1 = (in & RTP_LIVE_FLOOR) && s->seats >= RTP_SEATS_MIN &&
                     s->spread <= RTP_SPREAD_MAX;
  const int32_t squash_min = RTP_SQUASH_MIN * q + (int32_t)s->spread * 16;
  const int32_t off = squash_min + (RTP_OFF - RTP_SQUASH_MIN) * q;
  const int32_t slow = RTP_SLOW * q;
  const int32_t seat = s->seat;
  const bool fast = d <= -2 * slow; // (RTP_FAST is twice RTP_SLOW)
  const bool was_fast = (s->bits & RTP_B_FAST) != 0;
  if (fast && !was_fast)
    s->fast_at = now;
  s->bits = (uint8_t)(fast ? s->bits | RTP_B_FAST : s->bits & ~RTP_B_FAST);
  // On the floor: at or under the seat (pressure only pushes it deeper);
  // until the seat is known, where the travel says "bottom"
  const bool on_floor =
      seat ? (int32_t)level + off >= seat : (in & RTP_IN_BOTTOM) != 0;
  // Where the stem rests: the last level on the floor that was not on its
  // way up. A push that drains briskly falls by more than `slow` a level and
  // still counts. The level after a fast one does not: where a key is read
  // once a scan the filter's spike gate hands the first reading of the rise
  // on a scan late, as a level that looks flat
  if (!fast && !was_fast && on_floor &&
      (s->state >= RTP_HOLD || (s->bits & RTP_B_BACK))) {
    s->slow = level;
    s->bits |= RTP_B_SEEN;
  }

  if (s->state == RTP_HOLD) {
    // How much the level wanders here, of itself
    const int32_t a = d < 0 ? -d : d;
    s->noise = (uint8_t)((15 * (int32_t)s->noise + (a > 48 ? 48 : a) + 8) / 16);
    s->acc += level;
    if (++s->ms >= RTP_BLOCK_MS) {
      s->at = (uint8_t)((s->at + 1u) % RTP_RING);
      s->ring[s->at] = (uint16_t)(s->acc / RTP_BLOCK_MS);
      s->acc = 0;
      s->ms = 0;
      if (s->have < RTP_RING)
        s->have++;
    }
    // The held level: the oldest block, once there are two
    if (s->have >= RTP_HELD_FIRST)
      s->held = s->ring[(s->at + RTP_RING - (s->have - 1u)) % RTP_RING];
  }

  // Rule 2, once this hold has a held level. How far under it the level is,
  // and how far it must be for a let-go
  const int32_t drop = (int32_t)s->held - (int32_t)level;
  const int32_t squash = (int32_t)s->held - seat;
  // (a call that is being checked stays what it was: the noise moves on)
  const bool stiff =
      SOUL_RTP_STIFF && (s->state == RTP_FIRED ? (s->bits & RTP_B_STIFF) != 0
                                               : squash < squash_min);
  // How much of the squash must be gone (sixteenths), by step: 50 to 81%
  int32_t step = (int32_t)s->step + s->trim;
  step = step < 0 ? 0 : step >= RTP_STEPS ? RTP_STEPS - 1 : step;
  int32_t need = squash * (8 + step) / 16, patient = 0;
  int32_t mean = (int16_t)s->low, d4 = 0;
  // (what this key's own sway allows, by step as the share)
  const int32_t sw =
      (s->sway < RTP_SWAY_MIN ? RTP_SWAY_MIN : s->sway) * (8 + step);
  if (stiff) {
    // A stiff floor, or a seat that is not known well: the squash is too
    // small to take a share of. The share of all it can be (the squash and
    // how far the seats lie apart), and no less than what this key's own
    // sway allows: in the patient mean, or in one level (a step makes these
    // stricter, as it does the share)
    need = patient = (squash + 8 * (int32_t)s->spread) * (8 + step) / 16;
    // (>> 5: of 32. Nothing here is under zero)
    if (patient < (RTP_STIFF_MEAN * sw) >> 5)
      patient = (RTP_STIFF_MEAN * sw) >> 5;
    if (need < (RTP_STIFF_FAST * sw) >> 5)
      need = (RTP_STIFF_FAST * sw) >> 5;
    // The patient mean: how far the last few levels lie under the held one
    if (s->held && s->state >= RTP_HOLD && s->state <= RTP_FIRED) {
      // (x4; a level far off is a key on its way, not a mean)
      d4 = 4 * (drop > 2000 ? 2000 : drop < -2000 ? -2000 : drop);
      mean += (d4 - mean) / 4;
      s->low = (uint16_t)mean;
      if (s->state == RTP_HOLD) {
        // ... and how far it wanders in a hold. (One that is half way to a
        // let-go counts as that and no more: a let-go is no wander)
        int32_t a = mean < 0 ? -mean : mean;
        a = a > 2 * patient ? 2 * patient : a;
        int32_t far = (int32_t)s->sway << 8 | s->sway_lo;
        // It comes down half as fast as it goes up: a measure that followed
        // every lull of the reading would let a held key go in the next
        // unrest. (gcc shifts a number under zero as it divides, rounding
        // down: the mean then comes all the way down, where a division would
        // stop half a step short)
        const int32_t to = ((a > 255 ? 255 : a) << 8) - far;
        far += to >> (to < 0 ? 8 : 7);
        s->sway = (uint8_t)(far >> 8);
        s->sway_lo = (uint8_t)far;
      }
    }
  } else {
    if (s->state == RTP_HOLD)
      s->low = 0;
    // One hold of a key that has learned its floor is stiff reads a little
    // more: a share of that is still no less than what the key sways by.
    // (Only where the floor is stiff on any key: one that gives more and is
    // only small beside its noise keeps the share, as it always had)
    if (SOUL_RTP_STIFF && s->squash < RTP_STIFF_SURE &&
        (int32_t)s->squash * 16 < squash_min &&
        need < (RTP_STIFF_MEAN * sw) >> 5)
      need = (RTP_STIFF_MEAN * sw) >> 5;
  }

  switch (s->state) {
  case RTP_LAND:
    if (!on_floor) {
      if (s->bits & RTP_B_BACK)
        rtp_left(s, now, live1 && fast);
      else
        s->state = RTP_IDLE;
    } else if (d < slow && d > -slow) {
      if (++s->settle >= RTP_SETTLE_MS) {
        s->state = RTP_HOLD;
        s->low = 0;
      }
    } else {
      s->settle = 0;
    }
    break;

  case RTP_HOLD: {
    if (!on_floor) {
      // Off the floor with no pressure let-go before it
      rtp_left(s, now, live1 && fast);
      break;
    }
    // (not for a hold that hangs above its seat: that stem is on the spring,
    // not on the floor)
    if (!seat || !s->held || (in & RTP_IN_VETO) ||
        squash <
            (SOUL_RTP_STIFF ? -(slow + 8 * (int32_t)s->spread) : squash_min))
      break;
    if ((drop >= need && (int32_t)s->held - (int32_t)before >= need * 3 / 4) ||
        (stiff && mean >= 4 * patient)) {
      // Most of the push has gone, and quickly: the finger is leaving
      s->state = RTP_FIRED;
      s->bits = (uint8_t)((s->bits & ~RTP_B_STIFF) | RTP_B_FIRED |
                          (stiff ? RTP_B_STIFF : 0));
      s->fire = now;
      // (stiff: the mean starts from this level if that is further down, so
      // that a call by one level is not taken back for a mean that lags)
      s->low = !stiff ? level : mean > d4 ? (uint16_t)mean : (uint16_t)d4;
      if ((in & RTP_LIVE_PRESSURE) && (s->flags & RTP_ON))
        s->bits |= RTP_B_OUT;
    }
    break;
  }

  case RTP_FIRED: {
    if (!stiff && level < s->low)
      s->low = level;
    // (ticks: a quarter ms)
    // (the short check is for a key whose seats lie close, as rule 1 asks:
    // its floor is stiff, and the call comes as the stem is about to leave.
    // Where they lie far apart the stiff floor's way is taken because the
    // seat is not known, and that call can come early in the let-go)
    const bool quick = stiff && s->spread <= RTP_SPREAD_MAX;
    const uint32_t least = 4u * (quick ? RTP_CHECK_STIFF_MS : RTP_CHECK_MIN_MS);
    uint32_t check = 2u * s->lead + (quick ? 16u : 32u);
    check = !s->lead || check > 4u * RTP_CHECK_MAX_MS ? 4u * RTP_CHECK_MAX_MS
            : check < least                           ? least
                                                      : check;
    int32_t back = squash * RTP_BACK / 16;
    if (back < RTP_BACK_MIN * q)
      back = RTP_BACK_MIN * q;
    if (!on_floor)
      // The stem has left: it was a let-go
      rtp_left(s, now, live1 && fast);
    else if ((stiff ? mean < 2 * (patient < need ? patient : need)
                    : (int32_t)level - (int32_t)s->low >= back) ||
             (uint16_t)(now - s->fire) >= check)
      // The push is back: pressed again, by the finger. Or the stem still
      // sits on the floor: it never was a let-go
      rtp_wrong(s, in);
    break;
  }

  case RTP_OFF_FLOOR:
    if (seat ? (int32_t)level + off / 2 >= seat : (in & RTP_IN_BOTTOM) != 0) {
      // Down on the floor again without the usual rules having let go
      s->bits &= (uint8_t)~RTP_B_OUT;
      rtp_land(s);
    } else if (live1 && fast) {
      s->bits |= RTP_B_OUT;
    }
    break;

  case RTP_IDLE:
  default:
    if (on_floor)
      rtp_land(s);
    break;
  }
  return !(s->bits & RTP_B_OUT);
}

#if defined(RTP_COLD_OPTIONS)
#pragma GCC pop_options
#endif

// (keys 0..254: the firmware's key numbers are a byte, 255 = none)
rtp_slot_t *rtp_slot(uint32_t key) {
  if (key >= 255u)
    return NULL;
  for (uint32_t i = 0; i < SOUL_RTP_SLOTS; i++)
    if (rtp_slots[i].key1 == (uint8_t)(key + 1u))
      return &rtp_slots[i];
  return NULL;
}

bool rtp_step(rtp_slot_t *s, uint16_t adc, bool classic, bool at_bottom,
              uint8_t live, bool veto, uint32_t now_us) {
  const uint16_t now = (uint16_t)(now_us >> RTP_TICK_SHIFT);
  if (classic) {
    // (the first reading of a press too: the sum is empty between presses)
    s->sum += (uint32_t)adc << 4;
    s->n++;
    if ((s->bits & RTP_B_RUN) && (uint16_t)(now - s->bin) < RTP_BIN &&
        s->n != 255)
      return !(s->bits & RTP_B_OUT);
  } else if (!(s->bits & RTP_B_RUN)) {
    return false;
  } else {
    // The reading the usual rules let go at (rtp_end)
    s->sum = (uint32_t)adc << 4;
  }
  return rtp_level(s,
                   (uint32_t)(live & (RTP_LIVE_FLOOR | RTP_LIVE_PRESSURE |
                                      RTP_LIVE_LOCKED)) |
                       (classic ? RTP_IN_CLASSIC : 0u) |
                       (at_bottom ? RTP_IN_BOTTOM : 0u) |
                       (veto ? RTP_IN_VETO : 0u),
                   now);
}

#endif // SOUL_RTP
