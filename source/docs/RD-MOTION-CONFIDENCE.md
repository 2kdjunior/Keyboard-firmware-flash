# R&D 001 — Motion Confidence (experimental)

## Scope and prior art

Soul already has velocity-based Intent Trigger, Key Print, adaptive Lowest Point,
neighbour shadow, bump and rebound guards, per-key noise tracking and Rapid Trigger.
Do not reimplement these under new names. The shared core runs on several boards;
the MAD60 HE V1 is the first intended hardware validation target, not an assumption
that every MAD60 revision has identical wiring or MCU.

Research leads:
- TITAN Smart Press/KeystrokeDNA already publicly advertises speed-based early
  presses, release and per-key learning: https://titan.tekkus.ai/
- Motion smoothness is a real motor-control concept, but noise and sampling affect
  the result: https://doi.org/10.1186/s12984-015-0090-9
- Path straightness compares net displacement to total travel:
  https://movement.neuroinformatics.dev/dev/_modules/movement/kinematics/path.html
- Finger movement coupling varies by person, direction and adjacent fingers:
  https://pubmed.ncbi.nlm.nih.gov/27992598/ . A future experiment could learn
  directional pair coefficients instead of the existing fixed shadow ratio.
  Chords must never be assumed to be accidental.
- MAD60 open firmware reference: https://github.com/thienanbeou/unmad-firmware
  and board protocol/variant reference: https://github.com/acciaw/OpenMAD .
  A shared USB protocol is not proof of safe firmware interchangeability.

This is an independently implemented hypothesis, not a claim of patent novelty
or freedom to operate. No full patent search or production validation yet.

## Prototype

Enable SOUL_MOTION_CONFIDENCE=1 at compile time for the core. It is off by default.
At the existing shallow-actuation decision, examine the same timestamped speed
ring already in memory. Reject a fresh upward reversal of at least two travel
units, or excessive backward travel within the existing speed window. One-unit
quantisation is tolerated. No extra sample, wait timer, per-key state, persistence,
or new wire format. Normal firm-point presses, release and RT re-press logic
are unchanged. Runtime cost is a bounded loop only on eligible shallow candidates.
The thresholds are hypotheses, not tuned from player data. A deliberate shallow
tap can look identical to a brush; no classifier can guarantee zero mistakes.

## Validation

Run make -C source/core test and make -C source/core test-motion. Also test
SOUL_SPEED_WINDOW=4 and 8 where supported. Added synthetic A/B traces for a
monotonic press, meaningful retreat despite positive mean speed, one-unit
quantisation, slow firm press and firm fallback, including timer wrap. An isolated
C probe of the gate and simplified initial-actuation logic passed ten assertions
at each of window sizes 4 and 8; this is not the full firmware or host suite.

Next collect labelled, consented local traces (travel and timing; no typed
content) on the exact MAD60 revision: intentional shallow taps, rapid repeated
taps, chords, resting fingers, brushes, desk bumps, lighting changes and long
holds. Replay identical traces against the stock Soul decision and experimental
gate. Compare false actuations, missed presses, p50/p95/p99 added decision delay,
cycles, RAM and flash size; record the sample cadence and USB report timing
separately. Do not ship if meaningful intentional taps regress. Explore a
learned per-key threshold only after collecting sufficiently labelled data.
Use known supported bootloader/update paths, board identity checks, stock
backup and recovery; refuse unknown/signed-only hardware rather than bypassing
its protections. No release images, updater changes or flash operations in this PR.
