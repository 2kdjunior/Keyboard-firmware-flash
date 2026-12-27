/*
 * Everything at once (round 9), on the PC: fingers and settings by chance on
 * the key pipeline and the scan of sa_live_test.c. Every key has its own mix of
 * Intent Trigger, Ultra Click, Rapid Trigger (with and without Continuous),
 * dead zones and points; Lowest point mode, the shadow, Echo Guard, the bump
 * guard, Key Print and the picked switch come and go; so do profiles, always
 * reading, single live readings and the main loop's time; the lights jump and
 * the keyboard calibrates, with keys held too.
 *
 *   sa_fuzz_test [seconds] [seed] [seeds]     CALM=1: no changes meanwhile
 *
 * Whatever comes, and each is counted:
 *  ghost  a key nobody touches never presses
 *  stuck  a key is let go of within 60 ms of the finger's leaving (after a
 *         calibration with keys held: the rests have to be found again first,
 *         up to 3 s)
 *  lost   a stroke from the top to 3 mm and back presses once at least and
 *         lets go; and it is down for the PC while the finger is at the bottom
 *         and has not come up
 *  held   a key held through a change of settings or a calibration that is up
 *         until it is pressed again (told, no fault: Rapid Trigger with a
 *         shorter way is one of its reasons)
 */
#define SA_LIVE_MAIN live_main
#define SA_DELAY_MAIN delay_main
#include "sa_delay_test.c"
#undef main

static void setting(size_t off, uint8_t v) { wl_cache[SOUL_SETTINGS_OFFSET + off] = v; }
#define SETTING(f, v) setting(offsetof(soul_settings_t, f), (uint8_t)(v))

// One key's settings by chance; its firm point at most 2.6 mm deep
static void key_settings(int p, int k) {
  actuation_t *a = &ee()->profiles[p].actuation_map[k];
  soul_key_t *sk = &ss()->keys[p][k];
  a->actuation_point = (uint8_t)(12 + rn(rn(3) ? 60 : 154));
  a->rt_down = rn(3) ? (uint8_t)(4 + rn(rn(2) ? 6 : 60)) : 0;
  a->rt_up = rn(2) ? (uint8_t)(4 + rn(rn(2) ? 6 : 60)) : 0;
  a->continuous = rn(2);
  sk->flags = (uint8_t)((rn(2) ? SOUL_KEY_INTENT : 0) | (rn(5) ? 0 : SOUL_KEY_ULTRA) |
                        (rn(2) ? SOUL_KEY_PRINT : 0));
  sk->it_speed = (uint8_t)(3 + rn(12));
  sk->it_point = (uint8_t)(6 + rn(30));
  sk->it_lift = (uint8_t)(3 + rn(20));
  sk->top_dz = (uint8_t)(rn(2) ? rn(10) : 0);
  sk->bottom_dz = (uint8_t)(rn(2) ? rn(20) : 0);
}
static void profile_settings(int p) {
  SETTING(lowest[p], rn(3) == 0);
  SETTING(shadow[p], rn(2));
  SETTING(learn[p], rn(2) ? 0 : (rn(2) | rn(16) << 4));
  SETTING(echo_off, rn(16));
  SETTING(floor_on, rn(16));
  SETTING(floor_units, rn(2) ? 0 : rn(40));
}

typedef struct {
  double up_at;    // no finger on it since
  double down_at;  // at least 3 mm deep since (and not coming up)
  double top;      // deepest since it was last at the top, mm
  int presses;     // since then
  bool excused;    // a change of settings or a calibration meanwhile
  bool told_stuck, told_lost, told_ghost;
  bool ever;       // touched since the last calibration
  double least, most;
} watch_t;
static watch_t w[NKEYS];
static int ghosts, stuck, lost, held_up, strokes_seen;
static double excused_until;
static int last_event;
static double event_at;

static void tell(const char *what, int k, int *n) {
  if (++*n <= 4) {
    const actuation_t *a = &CURRENT_PROFILE.actuation_map[k];
    const soul_key_t *sk = SOUL_KEY(k);
    printf("  %s: key %d at %.4f s, finger %.2f mm (deepest %.2f), distance %d, dir %d, "
           "phase %d, rest %+d, reading %+d (filtered %+d, bottom %d) | point %d rt %d/%d%s flags %d speed %d early %d "
           "dead %d/%d lowest %d | event %d %.1f ms ago\n",
           what, k, t_now / 1e6, depth_mm(k, t_now), w[k].top, key_matrix[k].distance,
           key_matrix[k].key_dir, intent_state[k].phase,
           key_matrix[k].adc_rest_value - 1300 - (k * 37) % 97,
           value[k] - key_matrix[k].adc_rest_value,
           key_matrix[k].adc_filtered - key_matrix[k].adc_rest_value,
           key_matrix[k].adc_bottom_out_value - key_matrix[k].adc_rest_value, a->actuation_point, a->rt_down, a->rt_up,
           a->continuous ? " cont" : "", sk->flags, sk->it_speed, sk->it_point, sk->top_dz,
           sk->bottom_dz, soul_settings->lowest[ee()->current_profile], last_event,
           (t_now - event_at) / 1e3);
  }
}
static void excuse(void) { // a change while keys may be down
  for (int k = 0; k < NKEYS; k++)
    w[k].excused = true;
}
static void check(void) {
  for (int k = 0; k < NKEYS; k++) {
    watch_t *const x = &w[k];
    const double d = depth_mm(k, t_now);
    const bool on = key_matrix[k].is_pressed;
    if (changes[k]) {
      x->presses += on;
      changes[k] = 0;
    }
    if (d > 0.01) {
      if (x->up_at >= 0) { // sets off
        x->top = 0, x->presses = on, x->excused = false;
        x->told_lost = false;
      }
      x->up_at = -1;
      x->ever = true;
    } else if (x->up_at < 0) {
      x->up_at = t_now;
      if (x->top >= 3 && !x->excused) {
        strokes_seen++;
        // (`presses` has the one it may still make as the finger leaves)
        if (!x->presses && t_now > excused_until)
          tell("lost, no press", k, &lost);
      }
    }
    x->top = fmax(x->top, d);
    // Down at the bottom and not up again by more than noise
    if (d < 3 || (hand[k].from > hand[k].to && d < x->top - 0.02))
      x->down_at = t_now, x->told_lost = false;
    else if (t_now - x->down_at > 40e3 && !on && !x->told_lost) {
      x->told_lost = true;
      // (A key that came up a little before it went down again is a new press
      // only with its Rapid Trigger way: see `top`)
      if (x->excused || t_now < excused_until)
        tell("held", k, &held_up);
      else if (hand[k].from < 0.02)
        tell("lost, up at the bottom", k, &lost);
    }
    if (on && x->up_at >= 0 && t_now > excused_until) {
      const bool new = was[k] && changed_at[k] > x->up_at + 30e3;
      if (new && !x->told_ghost)
        x->told_ghost = true, tell("ghost", k, &ghosts);
      else if (!new && t_now - x->up_at > 60e3 && !x->told_stuck)
        x->told_stuck = true, tell("stuck", k, &stuck);
    }
    if (!on)
      x->told_stuck = x->told_ghost = false;
  }
}

static void calibrate(void) {
  playing = false;
  matrix_recalibrate(rn(4) == 0);
  playing = true;
  t_now = now_us;
  memset(was, 0, sizeof was);
  memset(changes, 0, sizeof changes);
}

int main(int argc, char **argv) {
  const double secs = argc > 1 ? atof(argv[1]) : 20;
  const uint32_t first = argc > 2 ? (uint32_t)atoi(argv[2]) : 1;
  const int many = argc > 3 ? atoi(argv[3]) : 1;
  const bool calm = getenv("CALM");
  const int only = getenv("EVENTS") ? atoi(getenv("EVENTS")) : -1; // a mask
  int bad = 0;
  if (getenv("SD"))
    sd = atof(getenv("SD"));
  live_on = true;
  wiring();
  for (uint32_t seed = first; seed < first + many; seed++) {
    fflush(stdout);
    const pid_t pid = fork();
    if (pid) {
      int st = 0;
      waitpid(pid, &st, 0);
      bad += st != 0;
      continue;
    }
    settings_t s = kinds[seed % 6];
    start(&s, seed);
    for (int p = 0; p < NUM_PROFILES; p++) {
      profile_settings(p);
      for (int k = 0; k < NKEYS; k++)
        key_settings(p, k);
    }
    for (int k = 0; k < NKEYS; k++)
      w[k].up_at = t_now;
    memset(changes, 0, sizeof changes);
    excused_until = t_now + 100e3;
    // (one hand of up to 8 keys, now and then a flat hand)
    const int most = seed % 5 == 4 ? 20 : 8;
    const double end = t_now + secs * 1e6;
    double finger = 0, event = t_now + 200e3, no_live = 0;
    int events = 0;
    while (t_now < end) {
      if (t_now > finger) {
        finger = t_now + rf(2e3, 40e3);
        int down = 0;
        for (int k = 0; k < NKEYS; k++)
          down += hand[k].to > 0.02;
        const int k = rn(3) ? (const int[]){K_W, K_A, K_S, K_D, K_Q, K_E}[rn(6)] : (int)rn(NKEYS);
        // (never the last one or two: keys nobody ever touches)
        if (k < NKEYS - 2 && t_now > hand[k].t0 + hand[k].move) {
          const double v = exp(rf(log(20), log(600)));
          const double now_mm = hand[k].to;
          hand[k].trem = rn(3) ? 0 : rf(0.002, 0.008);
          hand[k].ph = rf(0, 6.28);
          if (now_mm < 0.02 && down < most)
            go(k, rn(3) ? rf(3.05, 4) : rf(0.03, 3), v);
          else if (now_mm >= 0.02)
            go(k, rn(3) ? 0 : rf(0.05, 4), v);
        }
      }
      if (!calm && t_now > event) {
        event = t_now + rf(5e3, 250e3);
        int e = (int)rn(12);
        while (only >= 0 && !(only >> e & 1))
          e = (int)rn(12);
        last_event = e, event_at = t_now, events++;
        switch (e) {
        case 0: { // always reading
          const bool off = rn(2);
          SETTING(live_off, off);
          live_on = !off;
          if (off)
            slots = 0, out_live = -1;
          break;
        }
        case 1: // no live reading arrives for a while
          no_live = t_now + rf(1e3, 60e3);
          break;
        case 2: { // the main loop stands still
          const double until = t_now + rf(200, 40e3);
          while (t_now < until)
            visit();
          for (int k = 0; k < NKEYS; k++)
            w[k].down_at = t_now; // (nothing was looked at meanwhile)
          break;
        }
        case 3: { // some keys' settings
          excuse();
          const int p = (int)rn(NUM_PROFILES);
          for (int n = 1 + (int)rn(NKEYS); n > 0; n--)
            key_settings(p, (int)rn(NKEYS));
          break;
        }
        case 4: // another profile
          excuse();
          ee()->current_profile = (uint8_t)rn(NUM_PROFILES);
          break;
        case 5:
          excuse();
          profile_settings((int)rn(NUM_PROFILES));
          break;
        case 6: { // the picked switch
          excuse();
          const uint8_t in[8] = {0xBD, 1, (uint8_t)(rn(2) ? 0 : 40 + rn(60)), 0, 1};
          uint8_t out[8];
          matrix_travel_command(in, out);
          break;
        }
        case 7:
          led = -led_usual * rf(0, 1);
          break;
        case 8:
          led = 0;
          break;
        case 9: { // a calibration, one in four with keys held
          bool any = false;
          for (int k = 0; k < NKEYS; k++)
            any |= depth_mm(k, t_now) > 0.01 || t_now < hand[k].t0 + hand[k].move;
          if (rn(10) || (any && rn(4)))
            break;
          excuse();
          calibrate();
          excused_until = t_now + (any ? 3e6 : 50e3);
          break;
        }
        case 10: // Rapid Trigger off for a key (Dynamic Keystroke)
          excuse();
          matrix_disable_rapid_trigger((uint8_t)rn(NKEYS), rn(2));
          break;
        default:
          soul_misclick(255, 255, &(uint8_t){0}, &(uint8_t){0});
        }
      }
      if (t_now < no_live)
        tail = head;
      step_scan();
      check();
    }
    // Every finger up
    for (int k = 0; k < NKEYS; k++)
      if (hand[k].to > 0)
        go(k, 0, 200);
    while (t_now < fmax(excused_until, end) + 400e3) { // (the slowest take 200 ms)
      step_scan();
      check();
    }
    int down = 0;
    for (int k = 0; k < NKEYS; k++)
      if (key_matrix[k].is_pressed)
        tell("down at the end", k, &down);
    const bool fault = ghosts || stuck || lost || down;
    printf("seed %u: %d whole strokes, %d events: %d ghosts, %d stuck, %d lost, %d down at the end"
           " (%d held keys up after a change)%s\n",
           seed, strokes_seen, events, ghosts, stuck, lost, down, held_up, fault ? " FAULT" : "");
    fflush(stdout);
    _exit(fault);
  }
  printf("%d seeds with a fault\n", bad);
  return bad != 0;
}
