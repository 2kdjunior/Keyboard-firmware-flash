# Firmware 2.11: Echo Guard (2026-12-22)

Firmware 2.11 adds **Echo Guard** and the **Proof Recorder** (with the depth floor it can earn), to the MAD68 HE Limited, the other
MadLions V1 boards (Soul V1) and every non-lean build that has room for it. It was picked
from a 12-agent research pass (the notes and `SYNTHESIS.md` are not in this repository) on "what would let every key sit at the lowest actuation point
without misclicks".

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). 2.11 is checked in the core tests, a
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

A second research round (11 more agents; those notes and `SYNTHESIS.md` are not in this repository) found no further feature this sensor can turn into a big win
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

# Round 3 (Soul HE 2.19.0, Soul AT32 1.13.0)

A third research round (20 agents, two senior reviews; those reports are not in this repository) checked every claimed bug against
the code. Eight were confirmed; these are fixed here.

## Fixes

- **AT32 keys reacted late (all Soul AT32 builds).** The AT32 scan has no frame counter,
  so it filtered each reading at 1/16 per scan: a slow press reached the key's point
  5 to 11 scans after the sensor did, and Intent Trigger fired late. Now 1/8, and a
  reading 64 counts or more away from the filtered value moves 3/4 of the way at once
  (`MATRIX_EMA_ALPHA_EXPONENT 3`, `MATRIX_LOOP_FAST_DELTA 64` in
  `fw/keyboards/soul-at32/config.h`; `matrix.c`). Host test (pretend X68, about 1 ms a
  scan), scans late after the raw reading reaches the point: plain 116 at 2 %/ms
  +10/+11 to +1, 8 %/ms +6 to 0, 20 %/ms +5 to +1; RT 11/11 the same. Intent at 2 %/ms
  fires at 10 % of travel (was 16 %). All 306 phantom-hold checks still pass.
  MATRIX_COMMON_MODE and rest tracking are unchanged.
- **Intent key without Rapid Trigger could stay pressed** after a slow let-go that stopped
  just above rest (5 to 7 units). It now lets go once it has sat still under the point
  for 100 ms (`core/soul_core.c`, test_2178_slow_letgo_releases).
- **Key Print counted Rapid Trigger re-presses as Intent fires**, which skewed its
  advice. New `repress` bit in `intent_state_t` (in padding, still 88 bytes) and
  `soul_early_fire()`; Key Print, the misclick key's list, the live view, the event
  log and the Proof Recorder trial all use it (test_2178_repress_not_intent_fire).
- **A full settings log was cleaned up after only a 3 s pause** (a flash erase that
  stalls the scan). Now 30 s without key or settings activity; waiting writes are
  saved before a restart or the jump to the updater.
- **The v4 to v5 settings change loosened learned speeds** on keyboards coming from
  2.08/2.09; it now converts only from v3 or older.
- **The PC misclick button changed an Intent key's speed while learning was locked or
  Tournament mode was on.** It now respects both.

## New

- **Clean Read (AT32).** The ADC samples each sensor for 28.5 cycles instead of 7.5
  (0.74 to 1.52 us), and the playing scan waits at least 20 us after the select lines
  change, whatever the saved key map says, so a pressed key's reading can't leak into
  the next key read. Cost, worked out not measured: a frame goes from about 0.11-0.15 ms
  to about 0.28 ms on the MAD Light 60 HE (still over 3,000 scans a second).
- **Ghost check** (Test keys page, `app/ghostcheck.mjs`). Guided steps: hands off, then
  hold A, Q, Z and S in turn. It reads every key's raw value (command 5) and reports any
  key that moves with the held key, plus about how low each key can safely go. Reads
  only. Run it before and after installing Clean Read.
- **Counter-strafe practice** (Key Print page, `app/strafe.mjs`). The keyboard already
  timed A/D and W/S switches for Key Print; PAIRS (0xC7) now also sends the last switch
  per pair ([45..52] s16 ms, above 0 gap, below 0 both held; [53..56] key it went to;
  [57] 1, [58] 0xC7). The card shows each switch's gap or overlap against a target band.
  It reads only and adds no input, so it is allowed everywhere. 0 RAM, about 96 B flash.
- **Stop-and-Shoot practice** (Key Print page, under counter-strafe practice,
  `app/shotdrill.mjs`). Strafe with A and D, stop, and click the pad: the card works out
  about how fast you were still moving at the click (a model of flat-ground CS2 movement,
  good to about 10 ms) and says too early, good, over-tapped, or accurate but you waited,
  with a small speed curve and a session line (shots, % accurate, typical wait). From full
  speed the model is accurate 75 ms after pressing the other key and 207 ms after only
  letting go. Valorant gets the times only and a pointer to its own shooting error graph.
  While Key Print records, the keyboard's own timing of that switch shows under the shot.
  This is not new to the world: free web trainers already do it. It is here so it sits next
  to the keyboard's own switch timing. App only (no firmware change); it reads keys and
  clicks in this window only, sends nothing and hooks nothing outside it.

## Checks

- Core: `make -C core test` (20,533 checks, 0 failed).
- AT32 host tests: `sa_host_test` (settle floor), `sa_holds_run.sh` (ramp lag, v3/v4
  migration, locked/Tournament misclick).
- App: `ghostcheck_check.mjs`, `ghostcheck_ui.cjs`, `strafe_ui.cjs`, `shotdrill_check.mjs`,
  `shotdrill_ui.cjs`,
  `protocol_vs_firmware.mjs` (new PAIRS fields, replayed in the emulator).

## Needs a test on a real keyboard

- The 1/8 filter and 64-count fast path: noise check (Fn+J) and a 10 minute idle soak at
  1000 and 8000 Hz, with no phantom presses in the event log. 64 assumes key spans near
  700 counts; the MAD Light's real spans are not measured.
- Clean Read: run the ghost check before and after; the target is under 0.5 % ghost
  with noise no worse.

## Wrong claims from the research (not built)

Turning common-mode off on the MAD Light, "held RT ignores rt_up" (that is the hold
guard, by design), the crystal handling as a regression, an interrupted install leaving
the keyboard stuck, and LED coupling on this board. Nothing found replaces the
actuation rule itself: rounds 1 to 3 agree that on these sensors the gains left are
in clean readings and fewer bugs, not a new trigger.

# Round 5: "Fingers or settings?" (Settings cost card) and two Auto optimise fixes

From the round 5 P1 research (those notes, including `P1-settings-cost.md`, are not in this repository) and
its bench, `core/bench/strafe_cost_bench.c` (`make -C core bench-strafe`). Every number
below comes from that bench: the keyboard side is the real core code, the fingers are a
model (minimum-jerk strokes, three made-up players FAST, AVG and SLOPPY). None of it is
measured on a real keyboard or a real player yet.

## New: Settings cost (Key Print page, `app/settingscost.mjs`)

- A card under counter-strafe and Stop-and-Shoot practice. Press **Start measuring** and
  play: it starts Key Print, reads the keyboard's event log (0xB4: per stroke the deepest
  travel, the fastest speed and the time from 0.1 mm to the fire; strokes that never
  fired), Key Print's summary per key and the A/D, W/S overlaps.
- For each movement key it says in plain words what each setting costs on your own
  presses, for example "Your D actuation point costs you about 3 ms each time you switch
  to D" or "Your D Rapid Trigger let-go costs you about 2 ms each time you switch away from
  D", and one change with a **Use this** button. Use this writes only that one setting
  (actuation, Rapid Trigger, or Intent Trigger) of that one key, through the same writes
  as the Keys page, with **Undo the last change**. On good settings it says "Your D
  settings cost under 1 ms; the rest is your fingers."
- It never suggests or turns on SOCD (null bind): CS2 (Valve servers) and FACEIT ban it.
  When SOCD is already on for a movement pair, the card says so and counts only the press.
- The advisor is a port of the bench's `advise2`. For the settings a stroke was logged
  with, the logged time is the truth; for another setting it adds the difference a model
  of that stroke gives, so model errors mostly cancel. A change is offered only if no
  logged stroke that never fired would fire with it, it stays clear of the key's rest
  wobble, and no press that fires now is lost. Added for the app: each stroke keeps the
  settings it was logged with; keys without Intent Trigger log no speed, so a press gets
  Key Print's average speed scaled by its own time and a stroke that never fired counts as
  fast (the safe side); the one change shown is the single setting that saves the most and
  passes the safety rules on its own; under 1 ms of total saving is "good".
- **Honest limits.** The numbers are model-based and marked "about". In the bench the
  advice predicted its own effect to within about 1 ms at the median; on good settings
  (Soul defaults, AVG or FAST player) there is 0 to 1.3 ms to win and the card says so.
  The value is mostly when settings are off: on 2.0 mm with no Rapid Trigger the AVG
  player's settings share went 5.2 to 1.9 ms at the median after the advice (SLOPPY 9.7
  to 3.9 ms, dropped presses 239 to 0, false fires while resting 0 to 0.1 a minute). It
  does not yet flag chatter from settings that are too sharp (0.1 mm Continuous for a
  sloppy player). As far as a light web search found (about 10 searches, research note
  section 6) no other product shows a per-setting "this costs you N ms" from the player's
  own strokes; that is "not found", not proof.
- App only: 0 RAM, 0 flash. Needs the event log (2.10 builds with `SOUL_EVENTS`; the
  card is hidden elsewhere). The pretend keyboard makes up movement-key strokes from each
  key's settings while Key Print records.

## Fixes: Auto optimise

- **Counter-strafes got slower with Auto optimise** (core `kp_suggest`). It set the
  Intent Trigger speed to half the *average* press, so the slower half of counter-strafe
  presses missed Intent Trigger and waited for the firm point; it also lengthened the
  Rapid Trigger let-go to an eighth of the stroke. Now the speed is never stricter than
  the Soul default (6 units/ms, at least 4) and the let-go never longer than the default
  0.17 mm, unless the key misfired (then the stricter speed from its own presses stays).
  The top dead zone stays at least 4 units under the intent point. Settings share of a
  switch, p50 / p90 ms, `EPIS=1000 REST=60 make -C core bench-strafe`:

  | Player | Soul defaults | Auto optimise 2.19 (with the SOCD it wrote) | 2.19 without SOCD | Auto optimise now |
  |---|---|---|---|---|
  | FAST | 1.3 / 1.9 | 1.9 / 1.9 | 1.3 / 1.9 | 1.3 / 1.9 |
  | AVG | 1.9 / 3.9 | 3.9 / 5.8 | 2.6 / 5.2 | 1.9 / 3.9 |
  | SLOPPY | 3.2 / 10.3 | 6.4 / 9.0 | 4.5 / 8.4 | 3.2 / 8.4 |

  Absolute "new direction only" p50: FAST 6.9 / 7.0 / 6.8 ms (defaults / 2.19 / now),
  AVG 9.9 / 11.2 / 9.9, SLOPPY 17.8 / 17.1 / 16.1. AVG p90 is 28.1 against 28.0 ms on
  defaults (under one scan). False fires while resting: 0 for every player, before and
  after; SLOPPY's 43 dropped presses on defaults are 0 with Auto optimise. Test:
  `test_kp_suggest_not_slower` in `core/test_soul.c` (fails on the old code).
- **Auto optimise no longer writes SOCD by itself.** It wrote "last input wins" (or
  "deeper key wins") on A + D and W + S whenever the pair overlapped, which in the bench
  meant every player. SOCD is now written only when the player ticks "Also set SOCD",
  which says SOCD is banned in CS2 (Valve servers kick you) and on FACEIT and only OK in
  Valorant. Off out of the box and after a keyboard change. (The "Movement keys" quick
  setup still sets SOCD "last" as its card says; unchanged here.)
- The bench now shows Auto optimise three ways: "Auto optimise 2.19" (the old
  `kp_suggest`, copied into the bench, with the SOCD the 2.19 app wrote), "2.19 no SOCD",
  and "Auto optimise" (the core's `kp_suggest` now, no SOCD). `FIXTURE=path` writes every
  advice as a JSON line for the app's check.
- Also fixed: the Stop-and-Shoot card's Start button had the same id (`shgo`) as the share
  card's import button; it is `sdgo` now (features_208_ui failed on it).

## Checks

- Core: `make -C core test` (20,543 checks, 0 failed); `make -C core bench` (Echo Guard
  numbers unchanged).
- App: `settingscost_check.mjs` (the JS advisor against 21 of the bench's own advices,
  `tests/fixtures/settingscost_bench.jsonl`: the same settings, predictions and costs per
  setting to 1e-6; plus single-setting, safety, "about" and no-SOCD rules, and the
  no-speed case), `settingscost_ui.cjs`, `auto_optimise_ui.cjs` (SOCD only with the box),
  `strafe_ui.cjs`, `shotdrill_ui.cjs`, `tools_210_ui.cjs`, `kb_identity_ui.cjs`,
  `protocol_vs_firmware.mjs` (MAD68 build in the emulator, 90 ok).
  `features_208_ui.cjs`: its travel-graph wait (line 42) timed out on every run here, on
  the unchanged branch too; with that one wait skipped the rest passes (it failed at the
  share import before the `sdgo` fix).
- Builds: MAD68 HE Limited 105,384 B flash / 62,800 B RAM, ML2 123,596 B / 96,144 B,
  generic Soul AT32 87,768 B (of 88,064) / 80,992 B. The `kp_suggest` fix is +24 B of
  flash on each and 0 RAM.

## Needs a test on a real keyboard

- Record about 10 minutes of real play (event log + Key Print) and compare the card's
  predicted press times with the log. The slow tail of real presses is what the model can
  only guess, and the safety rules (b) and (c) were tuned on the model.
- Auto optimise's new speed cap on a real recording: no extra misfires in the event log.

## Release (Soul HE 2.21.0)

The kp_suggest fix changes the firmware, so the MAD68 HE Limited file is firmware 2.12
(INFO byte 24 = 5) and the AT32 files are Soul AT32 1.14.0 (MadLions ML2 and ML2-test,
RongYuan, universal). Rechecked at the MAD Light's scan (`DT=270 make -C core bench-strafe`):
the new Auto optimise is faster than 2.19's on every modelled player (settings share p50
FAST 1.9 to 1.1 ms, AVG 3.0 to 1.6, SLOPPY 3.2 to 2.7) with the same accidental presses
(0, 0, 0.7 a minute). Soul defaults stay a little faster but fire 1 to 16 times a minute from
resting fingers in this model; the Settings cost card does not show those yet.
