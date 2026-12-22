# MAD68 HE Limited sensor trace

This experimental Windows x64 kit pairs the app with a separate diagnostic build of Soul 2.11. Use only on a verified **MAD68 HE Limited** with original USB **373B:105C** and updater **373B:2027**. See [the board list](../app/devices.mjs) and [installer](../app/index.html). Other MAD68 variants are outside this test. The shared Soul ID 1209:0001 alone cannot identify a board.

## Before testing

1. Confirm the original model and IDs from your board or prior backup. Save your profiles, record the current firmware version and have the matching known-good updater file available. Stop if the board identity or recovery path is uncertain or a backup fails.
2. Extract the whole ZIP and open **App/Soul HE.exe** on Windows. The build is unsigned. Connect only the target keyboard. On the home page open **Other ways in → Install a firmware file…**. Choose **mad68he-limited-v2.11-trace.bin** from the kit. The ordinary bundled installation uses 2.10. Keep the cable connected through completion. Do not use a raw flash image.
3. Open **Test keys → Sensor trace**. Only a device advertising the recorder shows it. A version number of 2.11 alone is insufficient. This build includes [Echo Guard](CHANGES-2.11.md), so a comparison against 2.10 changes more than the recorder. Keep the same profile, calibration, lighting, polling and trigger settings throughout the experiment.
4. To return to the prior firmware use its matching updater file. For stock recovery use the app's stock restoration option with the correct original file. If the application firmware is unreachable, hold Esc while plugging in to enter the MadLions updater and use the matching stock file. Never force a mismatched file.

## Capture a false input

* For an untouched key firing, choose its label and **Next press**, click **Arm trace**, then leave the key alone. If a neighbour often causes it, press only that neighbour. Note which one. A deliberate press of the monitored key will consume the trigger.
* For a held key dropping out, hold it at the problem depth first, then arm **Next release** using the mouse. Keep the finger steady. For a spurious re-press, arm **Next press** while the key is already down.
* For comparison, record a deliberate press and an untouched **Manual freeze** sample. Collect separate captures under the same conditions. Use **Freeze now** for manual recording. A manual click after a brief glitch can miss it, so use automatic triggers for intermittent events.
* Once frozen, choose **Read capture → Export CSV** before rearming. Include which key, what your finger did, what the PC showed, trigger settings and whether a neighbour was moving. **Clear / off** erases the trace from keyboard RAM. Replugging loses it. Closing the app while powered leaves the recorder running or frozen. Reconnect the app to retrieve it. CSV files remain on disk and include key index and timing.

## Read the evidence

Start at the row with trigger equal to 1 and work backwards. The orange marker shows the same row on the travel graph. The full buffer holds 96 preceding samples, the edge and 31 following samples. Short captures can have fewer. Time coverage depends on actual scan cadence. Use unsigned differences of us and seq, both modulo 2³². A sequence discontinuity can indicate missed or repeated column readings. Exclude invalidTriple rows from comparisons of the three conversions.

| Observation | Interpretation and next comparison |
|---|---|
| One ADC differs from the other two, input jumps | A short disturbance is plausible. Compare which conversion diverges across events. Two agreeing conversions can also be wrong. |
| All three move together over several samples | A real field change or shared electrical disturbance could do this. Repeat hands-off, then with the neighbour moving. One sensor cannot distinguish these causes. |
| Input jumps but filtered stays steady | Check spikeAltered. The gate or smoothing may have contained the excursion. Check for a later edge. |
| Filtered looks stable but rest or bottom moves | Compare calibration and travel before and after the shift. The reference can change the mapped distance. |
| Press with earlyByIntent set | The Intent Trigger path registered an early press. Compare against a controlled press at the same settings. rtEnabled alone does not prove an RT decision. |
| A PC event occurs with no matching matrix edge | First verify key, trigger, timing and sequence continuity. Then inspect key mapping, later processing and host events separately. |

The trace is taken in [matrix_scan_key](../fw/src/matrix.c) before layout, SOCD and USB delivery. It cannot show what Windows received, simultaneous changes on other channels, physical displacement or absolute latency. The [ADC callback](../fw/src/hardware/stm32f405xx/analog.c) records the same three conversions used in the rounded mean. No filter parameters or settings are adjusted by the recorder.

## Protocol and units

[INFO](../fw/src/soul.c) bytes 30–31 contain ASCII RD. [Command BA](../fw/src/soul_raw.c) uses 64-byte reports, little endian. Byte 1 selects status 0, arm 1 (byte 2 zero-based key, byte 3 manual 0 / press 1 / release 2), freeze 2, clear 3 or read 4 (byte 2 chronological index, bytes 3–4 session ID). Only frozen rows can be read. IDs wrap after 65536 arms and reset on reboot.

[Reply decoding and CSV](../app/rawtrace.mjs) use bytes 1–2 RD, 3 format version 1, 4 state (off 0, armed 1, post-trigger 2, frozen 3), 5 key, 6 trigger mode, 7 count, 8 trigger index or 255, 9–10 session ID and 11 returned index.

| Bytes | Contents |
|---|---|
| 12–19 | Two uint32 values, matrix time in µs and column sequence |
| 20–25 | Three uint16 physical ADC readings in conversion order |
| 26–33 | Four uint16 counts, input = 4095 − rounded mean, filtered ADC, rest and bottom |
| 34–35 | Travel before dead zones and noise suppression, then effective travel, both 0–255 |
| 36 | Bits 0–7 indicate down, transition, Intent enabled, Lowest point active, RT enabled, early by Intent, spike gate changed input, unverified triple |
| 37–39 | RT guard and noise floor in ADC counts, then zero-based mux column |

## Bench evidence

The [Unicorn regression](../fw/keyboards/mad68he-limited/tests/check_raw_trace_emu.py) injects synthetic DMA readings and runs the linked callback, matrix and raw HID commands. It checks all 68 key states with recording on and off, rounding, wrap, trigger alignment, release, stale sessions and refusal paths. The [UI test](../app/tests/rawtrace_ui.cjs) uses a pretend keyboard in Chromium. Neither exercises Windows USB or real magnets.

GCC 15.2.1 builds used 105,516 → 106,496 bytes flash and 62,744 → 66,352 bytes RAM. In the [instruction benchmark](../fw/keyboards/mad68he-limited/tests/bench_raw_trace.py) the idle scan plus layout step took 41,021 emulated instructions before the patch, 41,748 with the recorder off and 41,862 armed. The press step took 43,237 / 43,964 / 44,078. These exclude DMA interrupts and HID traffic. Additional work exists even when off. Measure timing and false edges on hardware before considering a release.
