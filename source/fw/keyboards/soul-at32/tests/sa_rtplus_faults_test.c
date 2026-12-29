/*
 * KNOWN TO FAIL. Rapid Trigger + (4.1), faults found and not mended yet.
 *
 * Every check in this file that begins "FAULT" fails as the code stands:
 * each one is the smallest case that shows a fault, in the real key pipeline
 * on the PC (the rig of sa_rtplus_test.c). tools/test_all.py finds the file
 * by its name and lists it as host/sa_rtplus_faults: that test fails until
 * the faults are mended. When one is mended its check passes: move it into
 * sa_rtplus_test.c then.
 *
 *   sh fw/keyboards/soul-at32/tests/sa_rtplus_faults_run.sh [seed]
 *
 * A key on a floor that gives 2 counts learns (10 taps without its flag, 40
 * with it: the pressure part is on), then is held down on the floor. With no
 * change of the push the reading falls by 4 counts for 120 ms: the pressure
 * part lets the key go and checks that call.
 *
 * 1. Forget during the check. While the call is being checked, what the key
 *    has learnt is forgotten (0xBF, 1, key: "forget this key" in the program;
 *    0xBF, 1, 255 is what Fn + K does). The key must be down again when the
 *    check time is over, at most 42 ms later. It is not: it reads up for the
 *    rest of the hold, with the finger on the floor, until the finger lifts.
 *    (rtp_forget keeps RTP_B_OUT, the slot starts again from "idle", and
 *    nothing on the way back to "held" takes the bit off.)
 *
 * 2. The learning lock (Fn + L). With learning locked, the same shift comes
 *    12 times. Without the lock five calls that are taken back switch the
 *    pressure part off for this key. With the lock nothing is counted
 *    against the key: it lets go at every shift, for about 10 ms each time,
 *    and would do so for ever.
 */
#define SA_RTPLUS_NO_MAIN 1
#include "sa_rtplus_test.c"

typedef struct {
  int on_after;  // taps until the pressure part was on (0: it is not)
  int called;    // the pressure part let the key go at the shift
  double up_ms;  // D read up in the hold after the shift, in all
  int up_at_end; // ... and still at its end, with the finger on the floor
  int let_gos;   // D's let-gos in the hold
  int row[4];    // score, step, wrongs, flags at the hold's end
} fault_t;

static void learn(const settings_t *s, uint32_t seed, fault_t *r) {
  memset(r, 0, sizeof(*r));
  ns = 88172645;
  memset(oct, 0, sizeof(oct)), memset(oct_at, 0, sizeof(oct_at));
  memset(pt_n, 0, sizeof(pt_n)), memset(pt_at, 0, sizeof(pt_at));
  memset(ev_n, 0, sizeof(ev_n)), memset(seen, 0, sizeof(seen));
  usual_intent = (s->flags & SOUL_KEY_INTENT) != 0;
  trace_on = false;
  start(s, seed);
  led_step = 0, led = 0;
  trace_on = true;
  srun_t t;
  memset(&t, 0, sizeof(t));
  taps_lift(&t, S_ON, "teach", 10, 2);
  flag(keys[0], true);
  taps_lift(&t, S_LEARN, "learning", S_LEARN_N, 2);
  r->on_after = t.on_after;
}
// The reading falls by SHIFT_BY counts for 120 ms, the push stays
static void shift_at(double ts) {
  to(0, ts, FLOOR + 2), to(0, ts + 200, FLOOR + 2 - SHIFT_BY);
  to(0, ts + 120e3, FLOOR + 2 - SHIFT_BY), to(0, ts + 120.2e3, FLOOR + 2);
}
// What D did from event `from` on, until now
static void sum_up(fault_t *r, int from, double t0) {
  double up_since = -1;
  for (int e = from; e < ev_n[0]; e++)
    if (!evs[0][e].down)
      up_since = evs[0][e].t, r->let_gos++;
    else if (up_since >= 0)
      r->up_ms += (evs[0][e].t - up_since) / 1e3, up_since = -1;
  if (up_since >= 0)
    r->up_ms += (t_now - up_since) / 1e3, r->up_at_end = 1;
  row4(r->row);
  (void)t0;
}

static void forget_in_check(const settings_t *s, uint32_t seed, bool all, fault_t *r) {
  uint8_t out[64];
  learn(s, seed, r);
  down_at(t_now + 1000, 2);
  run_to(t_now + 300e3);
  const int from = ev_n[0];
  const double t0 = t_now;
  shift_at(t_now + 1000);
  // (scan by scan, until the call is being checked and the key reads up)
  while (t_now < t0 + 150e3 && !r->called) {
    run_to(t_now + 1);
    const rtp_slot_t *sl = rtp_slot((uint32_t)keys[0]);
    r->called = sl && sl->state == RTP_FIRED && (sl->bits & RTP_B_OUT);
  }
  if (r->called)
    cmd(SOUL_CMD_RTP, 1, all ? 255 : (uint8_t)keys[0], out);
  run_to(t0 + 1400e3);
  sum_up(r, from, t0);
  up_now(2);
}

static void shifts_locked(const settings_t *s, uint32_t seed, fault_t *r) {
  learn(s, seed, r);
  for (int p = 0; p < NUM_PROFILES; p++)
    ss()->learn[p] |= SOUL_LEARN_LOCKED;
  run_to(t_now + 400e3); // (looked up four times a second)
  down_at(t_now + 1000, 2);
  run_to(t_now + 300e3);
  const int from = ev_n[0];
  const double t0 = t_now;
  for (int i = 0; i < 12; i++) {
    const double ts = t_now + 1000;
    shift_at(ts);
    run_to(ts + 299e3);
  }
  r->called = 1;
  sum_up(r, from, t0);
  up_now(2);
}

int main(int argc, char **argv) {
  const uint32_t seed = argc > 1 ? (uint32_t)atoi(argv[1]) : 1;
  static const settings_t sets[] = {
      {"Rapid Trigger 0.1 mm", 64, 6, 6, false, 0, 6, 8, 0, false},
      {"defaults (Intent Trigger, 0.17 mm)", 116, 11, 11, false, SOUL_KEY_INTENT | SOUL_KEY_PRINT, 6, 8, 0, false},
  };
  wiring();
  fault_t *const r = mmap(NULL, sizeof(fault_t), PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANONYMOUS, -1, 0);
  if (r == MAP_FAILED)
    return perror("mmap"), 2;
  printf("KNOWN TO FAIL: faults of Rapid Trigger + (4.1) that are not mended yet\n");
  for (size_t i = 0; i < sizeof(sets) / sizeof(sets[0]); i++)
    for (int c = 0; c < 3; c++) {
      fflush(stdout);
      const pid_t pid = fork();
      if (!pid) {
        live_on = true;
        if (c < 2)
          forget_in_check(&sets[i], seed, c == 1, r);
        else
          shifts_locked(&sets[i], seed, r);
        fflush(stdout);
        _exit(0);
      }
      int st = 0;
      waitpid(pid, &st, 0);
      CHECK(!st && r->on_after && r->called, "%s: the run ended with %d, on after %d taps, a call at the shift: %d",
            sets[i].name, st, r->on_after, r->called);
      if (c < 2) {
        printf("%s, forget (%s) while a call is checked: D read up for %.1f ms of the hold%s\n", sets[i].name,
               c ? "all keys, Fn + K" : "this key", r->up_ms, r->up_at_end ? ", and still at its end" : "");
        CHECK(!r->up_at_end && r->up_ms <= RTP_CHECK_MAX_MS + 2,
              "FAULT 1, %s: after a forget during the check the key read up for %.1f ms with the finger on the"
              " floor%s", sets[i].name, r->up_ms, r->up_at_end ? ", until the finger lifted" : "");
      } else {
        printf("%s, learning locked, 12 shifts: %d let-gos, up %.1f ms in all, wrongs %d, score %d, pressure part"
               " %s\n", sets[i].name, r->let_gos, r->up_ms, r->row[2], r->row[0], r->row[3] & 1 ? "still on" : "off");
        CHECK(r->let_gos <= 5 || !(r->row[3] & 1),
              "FAULT 2, %s: with learning locked the key let go at %d of 12 shifts and the pressure part is still on"
              " (score %d)", sets[i].name, r->let_gos, r->row[0]);
      }
    }
  printf("%d checks, %d failures (this file is known to fail: see its head)\n", checks, failures);
  return failures != 0;
}
