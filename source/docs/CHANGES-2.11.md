# Firmware 2.11: Echo Guard (2026-12-22)

Firmware 2.11 adds **Echo Guard** and the **Proof Recorder** (with the depth floor it can earn), to the MAD68 HE Limited, the other
MadLions V1 boards (Soul V1) and every non-lean build that has room for it. It was picked
from a 12-agent research pass (`/mnt/project-files/madlions-68he/research/flagship-2026-12-22/`,
`SYNTHESIS.md` there) on "what would let every key sit at the lowest actuation point
without misclicks".

**Nothing in 2.11 has run on a real keyboard.** It is checked in the core tests, a
stroke-model benchmark against 2.10, the chip emulator on the real MAD68 image and the
program's page tests. Whether Abel's own misclicks come from neighbouring fingers at all
is not proven; the event log (0xB4) on his keyboard is what can settle it.

Version numbers: MAD68 and Soul V1 report 2.11 (bcdDevice 0x0211); INFO byte 24 = 4,
byte 27 = 1 when the build has Echo Guard, byte 28 = 1 when it has the Proof Recorder.

## What it does

Fingers are linked. When one finger strikes a key, the fingers beside it are dragged
down a little, a few milliseconds later (finger "enslaving": Zatsiorsky, Latash,
Häger-Ross and Schieber). With every key at the lowest point, that drag is enough to
press A or D when you only meant W. Electronic drum kits have the same problem between
pads and solve it with crosstalk cancel; Echo Guard is that idea for key travel.

For 80 ms after a key starts a strike (speed at least 3 units/ms, past 8 units), a
neighbouring key that is

- shallower than the striking key, and
- moving at most half as fast as the strike's peak speed,

must reach the echo depth (64 units, 1.0 mm on 4 mm switches) before its first press
fires. That holds for the firm point and for early fires (Intent Trigger, Lowest point
steps). Once the striking key has stopped moving down fast for 30 ms, the hold is lifted
and the key fires at its normal point again.

What it never does:

- It never touches a let-go or a Rapid Trigger re-press. A key already down is not
  affected.
- It never creates or times an input. It can only make a press wait, so it is legal
  everywhere SOCD-free play is (no rule names it; it is not a macro or SOCD).
- A–D and W–S (the SOCD / Key Print pairs) never hold each other, so counter-strafing
  is untouched. W, A, S and D do guard each other otherwise (W–A, W–D, S–A, S–D).
- A fast real press is never held: it is faster than half the strike.

Neighbours: a wider table than the neighbour shadow's (2.08). Keys one row apart count
as neighbours when their centres are within 5 quarter-keys, so W–D and W–A both count.

Learning: only from what you tell it. The misclick key (Fn+Backspace by default) right
after an echo fire makes that key's echo depth 8 units deeper (most 1.5 mm); Missed it
(Fn+Enter) on a held stroke makes it 8 units shallower (least 0.6 mm). In RAM only, back
to 1.0 mm at power-up. An automatic loosen was tried and removed: a real A press often
follows an echo, so it ratcheted A and D looser on its own.

## Cost

On the stroke model (`core/bench/echo_bench.c`, `make -C core bench`), 4 seeds x 3000
actions, MAD68 scan period:

| | 2.10 | 2.11 Echo Guard |
|---|---|---|
| Echo fires (a dragged key fired) | 6.47% of strokes | **2.44%** (-62%) |
| Real presses missed | 0.45% | 0.11% |
| Real press delay, mean / p95 | 2.67 / 5.07 ms | 2.74 / 5.25 ms |
| Soft slow second key of a diagonal, missed | 3.46% | 0.84% |
| Soft slow second key, delay p95 | 22.6 ms | 26.9 ms |
| Brushes that fired | 19.1% | 18.5% |

Robustness (same model, one thing changed):

| Change | Echo fires 2.10 → 2.11 | Note |
|---|---|---|
| No finger coupling at all | 0 → 0 | soft second key p95 18.1 → 31.5 ms, press p95 5.32 → 5.51 ms: the cost when there is nothing to catch |
| Coupling x0.5 | 0.37% → 0.05% | |
| Coupling x1.5 | 13.90% → 8.13% | soft missed 7.65% → 2.32% |
| No soft diagonals | 6.59% → 2.64% | |
| Every diagonal soft | 6.31% → 2.75% | |
| Echo lag up to 50 ms | 6.32% → 3.84% | |

Tuning tried and not taken: window 80 ms with no lag release (echo 1.27%, soft p95
53 ms), 60 ms (1.89%, 37 ms), lag 40 ms (2.10%, 33 ms), 40 ms window (2.60%, 26 ms),
lag 20 ms (3.03%, 24 ms), "sticky" hold until the key comes back up (soft missed 13.4%),
firm point only (early fires not held: 3.39%).

**Every coupling number in the model is a guess from the finger research turned into
key travel.** Read the table as "Echo Guard wins in a fair fight", not as real rates.

Firmware size (MAD68): flash 103,892 B (13.2%), RAM 63,016 B (48.1%); Echo Guard adds
about 1.2 KB of RAM (state ~670 B, neighbour table 544 B).

## Commands and settings

- **0xB8 ECHO**: get / set per profile / forget learned depths, with counters (caught,
  pressed on, retries). See `PROTOCOL.md`.
- Settings v5 byte `echo_off` (from `reserved5`): bit per profile where it is OFF, so
  every keyboard already on 2.10 settings gets it on, with no settings change.
- Misclick (0xB1 / the misclick key) reply kind 3 = an Echo Guard depth was changed.
- Soul HE: Key Print page, next to Neighbour guard: Echo Guard switch per profile, what
  it caught since power-up, and "Undo what the misclick keys taught it".

## Proof Recorder and the depth floor

A second research round (11 more agents, `research/flagship-round2-2026-12-22/`, see
`SYNTHESIS.md` there) found no further feature this sensor can turn into a big win
without real data: the shallow end of travel is where the sensor resolves least (about
0.9 ADC counts per unit near the top on the MAD68). Its pick was to let the keyboard
prove a change on the player's own hands before it is switched on.

- **The trial.** On every press of an Intent / Lowest point key the keyboard also asks
  "would a stricter rule have fired this?". The rule is a depth floor: no early fire
  shallower than 26 units (0.41 mm). A press is refused by the trial when it fired early
  and, while still down, never reached the floor while moving fast, nor the firm point.
  A merely later fire is not a refusal. It changes nothing the keyboard sends.
- **The labels.** The misclick key now marks any key that just fired, not only early
  fires. A firm-point fire is only marked in the event log (B1 kind 4); nothing learns
  from it, since speed did not cause it. Marked while the key is still held, the stroke
  is marked when it ends.
- **The counts** (0xB9): fires, fires the trial refused, fires you marked, marked fires
  the trial refused. Each 0xB4 event carries the trial's verdict in byte 2 bit 7.
- **The verdict** (Soul HE, Key Print page): from 30 marks on, the floor is "proven on
  your hands" when it would have stopped at least 30% of the marked misclicks and blocked
  at most 0.2% of the other presses. Then a button turns it on for the profile.
- **The depth floor** (settings v5 bytes `floor_on`, `floor_units`; 0xB9 op 3): in the
  profiles where it is on, Lowest point mode's early point is raised to the floor (never
  past the firm point). Off by default: the owner wants the lowest point unless his own
  presses say otherwise.

In the round-2 model (with Echo Guard on) the floor took brush fires from 18.5% to 13.5%
with no added misses or delay; that rests on made-up brush depths, which is exactly why
the decision is left to the Proof Recorder.

Cost: about 60 bytes of RAM (three key bitmaps, the counts) and a few compares per
Intent key per scan. Builds with the event log only (not the Keychron HE builds or the
generic Soul AT32 build).

Checks: core `test_211_trial`; emulator `check_211_proof_emu.py` (INFO byte 28, 0xB9
get/set/refusals, a 21-unit fast stroke refused and a 29-unit one accepted with both
still firing, misclick kinds 1 and 4 with the counts, a mark while held, the depth floor
switch stopping the 21-unit stroke and not the 29-unit one); app `features_208_ui.cjs`
(Proof Recorder panel, verdict, floor on/off, start again), `protocol_vs_firmware.mjs`.

## Which builds have it

`SOUL_ECHO_ON` = not `SOUL_LEAN` and `SOUL_ECHO` (1 by default). Keys covered: keys in
Intent Trigger or Lowest point mode (plain and Rapid-Trigger-only keys are not held).
The table needs key positions (`SOUL_KEY_POS_QUARTERS` or the board block); without
them (0xB8 out[12] = 0) it never acts.

## Checks

- Core: `make -C core test` (test_211_echo; 20,462 checks).
- Benchmark: `make -C core bench`.
- Emulator, real MAD68 image: `fw/keyboards/mad68he-limited/tests/check_211_echo_emu.py`
  (INFO, 0xB8 get/set/refusals, echoes held on A and D while W is struck, fast / slow /
  late real presses and the A–D pair not held, misclick kind 3, missed it, forget).
- App: `app/tests/features_208_ui.cjs` (Echo Guard panel, 2.10 keyboard without it),
  `app/tests/protocol_vs_firmware.mjs` (2.11 block).

## Not proven on hardware

- That Abel's misclicks are neighbour-finger echoes (the event log can tell).
- The 64-unit echo depth and the 30 ms lag on real fingers.
- RAM on the AT32 updater builds (see "Which builds have it" in the PR).
