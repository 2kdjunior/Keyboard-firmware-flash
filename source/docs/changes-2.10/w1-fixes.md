# 2.10 W1: fixes and safety

Builder W1. Sources: `research/swarm-2026-12-19/bug-audit.md` (findings 1-4, 6, 7) and
`upstream-and-open.md` (item 1 ADC chain, item 6 rest drift). Every change has a test that
fails on the 2.09 base and passes now (core `test_soul.c`, emulator `check_210_fixes_emu.py`,
`check_207_store_emu.py` test 5). Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once).

## What changed

1. **No chatter at the actuation point** (`core/soul_core.c` Intent path, `fw/src/matrix.c`
   plain Rapid Trigger path). With Rapid Trigger on and Continuous off, a pressed key used to
   reset as soon as it read one unit under the point it fired at, so a finger resting on that
   point gave press/reset/press... (999 presses in 0.5 s in the emulator). While pressed, the
   reset point now has the plain key's hysteresis, `min(6, point / 2)` units (at most 0.09 mm),
   checked before the hold guard. Released/UP states keep `< point`: RT re-press is unchanged.
   Cost: a slow firm-point press lets go up to 6 units lower, the same as a plain key.
2. **"W keeps walking" in Lowest point mode** (`core/soul_core.c`). With Rapid Trigger on, a
   press now lets go (to INTENT_LIFTED) once the key is back under the intent (lowest) point,
   held or not. A 0.2-0.3 mm hold could not rise the hold guard's 0.25 mm, so a lightly resting
   finger kept W down. LIFTED re-presses only after `rt_down` more travel, so noise there does
   not chatter. Gentle holds above the point stay held (`check_209_hold_emu` test 4 unchanged).
   Core: 18 shallow-hold cases, 3 stuck before, 0 now.
3. **Key held through a USB bus reset** (`fw/src/hid.c`). `tud_mount_cb` (every
   SET_CONFIGURATION, so after a plug-in, an unplug and also after a bus reset, which TinyUSB
   does not report as an unmount) forgets what the PC was sent; keys still held go in the first
   report. (The audit's `tud_umount_cb` version did not cover a bare bus reset.)
4. **ADC chain self-restart** (`fw/src/hardware/stm32f405xx/analog.c`, MAD68 / V1 boards, not
   the Bytech or AT32 drivers). `HAL_ADC_ErrorCallback` (overrun, DMA error) stops the DMA
   stream, clears every flag and HAL state and converts the current column again after the
   settle delay. `analog_task` restarts the chain when no frame came for 20 ms
   (`ANALOG_STALL_MS`; a main-loop gap over 5 ms, e.g. a flash erase, restarts the wait). If a
   restart brings no frame either (40 ms), `analog_stalled()` is true and `matrix_scan` lets go
   of every key once; frames back = keys still down press again.
   **For the integrator:** `uint32_t analog_fault_count(void)` (saturates at 65535, counts
   every restart), declared in `analog_api.h` under `ANALOG_HAS_HEALTH`; put it in INFO.
5. **Flash clean-up never mid-game** (`fw/src/wear_leveling.c`, `fw/src/main.c`, `fw/src/soul.c`):
   - waiting for idle starts at half the log (`WL_CONSOLIDATE_SOON_BYTES` default
     `WL_WRITE_LOG_SIZE / 2`, was 4096) for every board;
   - a clean-up still pending at power-up runs inside `wear_leveling_init` (plug-in time);
   - a full log while `wear_leveling_busy()` (main.c: a key pressed, or one pressed < 3 s ago,
     USB not suspended) no longer consolidates inline: that write and every later one go to the
     cache only (`wl_deferred`), a transaction too (no marks written), until the idle clean-up
     (30 s no key, or suspend) writes the whole cache. A power cut first loses all of those
     writes together; the flash keeps the state before them. Torn-write and transaction tests
     (`check_207_store_emu` 2-4) unchanged and passing;
   - the automatic Lowest point save writes at most 4 keys per scan (was up to 68 at once in
     `matrix_frame_end`) and pauses while a key is active. The LP_RESET command still saves
     everything at once. The learner's rules are not touched.
6. **Smaller ones.** (a) Column scan: after a stall the catch-up now calls
   `matrix_frame_begin()` when it lands on a column other than 0 (bump guard could add up two
   part frames and trip for 40 ms). (b) Mac mode toggled with Alt/GUI held: `hid_mac_swap`
   swaps the held Alt/GUI report bits when the mode changes, so the release takes out the right
   bit (Win lock still drops GUI).
7. **Rest tracking pauses while a key is in a press state** (`fw/src/matrix.c`, Leiifa's "pause
   drift during active RT"). The upward rest move is skipped while the key was in a Rapid Trigger
   DOWN/UP or Intent DOWN/LIFTED state in the tracking window, for at most
   `MATRIX_REST_ACTIVE_HOLD_WINDOWS` (250 x 100 ms = 25 s) after its last press, so a key whose
   rest really moved cannot block itself for ever. The downward path and the maths are unchanged
   (W5 owns those).

## SOUL_LEAN (generic Soul AT32, 86 KB flash)

`keyboards/soul-at32/config.h` defines `SOUL_LEAN`, which leaves out: the cache-only deferral
of a full log while busy (a full log consolidates at once there, as in 2.09), the spread Lowest
point save, the rest-tracking pause and the Mac mode fix. Kept: chatter, shallow hold, USB
re-send, half-log threshold, boot clean-up. soul-at32 with this toolchain (arm-none-eabi-gcc
13.2): base 2.09+v5 88232 B (already 168 B over the 86 KB region here), with W1 88384 B
(+152 B). The brief's "136 B spare" must be from another toolchain; the integrator has to look
at this board's budget across all builders.

## Tests

- Core (`core/test_soul.c`): `test_210_reset_chatter` (499 extra presses before, 0 after),
  `test_210_shallow_hold_lets_go` (3 stuck cases before, 0 after).
- Emulator `check_210_fixes_emu.py`: chatter 999 -> 0 (plain RT and Intent+RT); rest under a
  hovering finger moved +2..+5 counts before, 0 now (an idle key still follows its sensor);
  USB unplug and bus reset 0 -> W re-sent; Mac mode modifiers stuck 0x04/0x08 -> 0; column
  stall bump trip 1 -> 0; ADC overrun and DMA error restart (no handler before), 20 ms stall
  restart, keys let go at 40 ms, W pressed again once frames are back.
- `check_207_store_emu.py` test 5 updated (deliberate behaviour change): threshold half the log
  (was 4096); "a full log consolidates at once, key down or not" is now "with a key down it
  waits in the cache, a power cut loses those writes together, the idle clean-up keeps them; an
  idle keyboard consolidates at once"; boot-time clean-up of a pending log.

## Not proven on hardware

- ADC restart: register sequence checked only against the HAL source and the emulator's flat
  register model (no real overrun was injected on silicon). If a real overrun happens every
  frame, the counter climbs and keys drop after 40 ms each time: watch `analog_fault_count`.
- Bus reset path: relies on TinyUSB calling `tud_mount_cb` after re-enumeration (it does in
  usbd.c), checked in the emulator by calling the callbacks directly.
- Flash: deferral keeps settings in RAM until the next idle 30 s or USB suspend; a power cut in
  between loses them (all together). The extra erases (half-log threshold) double the erase
  count, still decades of flash life by the audit's estimate.
- LP save spreading adds at most ~4 log entries per scan (~130 us, guess).
