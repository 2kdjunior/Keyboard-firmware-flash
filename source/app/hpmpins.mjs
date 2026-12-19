// Soul HPM: which HPMicro HPM5300 pad stands behind each pin id the key
// finder uses. The finder (fw/src/soul_at32.c, shared with Soul AT32) names
// pins the AT32 way (port * 16 + pin, PA0 = 0, PB0 = 16 ...); on an HPM5300
// keyboard those ids are only labels, and this table turns them back into
// the real pad names for the screen. It must match the C tables in
// fw/src/hardware/hpm5300/soul_hpm_hw.c (app/tests/hpmisp_check.mjs checks).
//
// ADC0 channel c sits on PB(8 + c) for c < 8 and on PB(c - 8) for c >= 8
// (hpm_sdk hpm5300evk pin notes). Pads left out on purpose: PA02/PA03 (the
// BOOT straps), PA04-PA08 (debug port), PA24-PA31 (USB and the in-package
// flash), port X (crystals) and port Y.

const id = (port, pin) => port * 16 + pin;

// AT32 ids the finder treats as analog inputs, in ADC channel order 0..15
export const HPM_ADC_IDS = [id(0, 0), id(0, 1), id(0, 2), id(0, 3), id(0, 4), id(0, 5), id(0, 6), id(0, 7),
  id(1, 0), id(1, 1), id(2, 0), id(2, 1), id(2, 2), id(2, 3), id(2, 4), id(2, 5)];

// Plain (switch-only) ids and their HPM pads, in the C table's order
export const HPM_PLAIN_IDS = [id(0, 8), id(0, 9), id(0, 10), id(0, 11), id(0, 12), id(0, 15), id(1, 2), id(1, 3), id(1, 4),
  id(1, 5), id(1, 6), id(1, 7), id(1, 8), id(1, 9), id(1, 10), id(1, 11), id(1, 12)];
export const HPM_PLAIN_PADS = ["PA00", "PA01", "PA09", "PA10", "PA11", "PA12", "PA13", "PA14", "PA15", "PA16",
  "PA17", "PA18", "PA19", "PA20", "PA21", "PA22", "PA23"];

const two = (n) => String(n).padStart(2, "0");
export const hpmAdcPad = (c) => `PB${two(c < 8 ? 8 + c : c - 8)}`;

const MAP = new Map();
HPM_ADC_IDS.forEach((p, c) => MAP.set(p, { pad: hpmAdcPad(c), adc: c }));
HPM_PLAIN_IDS.forEach((p, i) => MAP.set(p, { pad: HPM_PLAIN_PADS[i], adc: null }));

// The HPM pad behind an AT32-style pin id, or null when the id has none
export function hpmPad(p) { return MAP.get(p)?.pad ?? null; }
// "PB08 (ADC0 ch0)" style label for the screen; "-" when there is no pad
export function hpmPinName(p) {
  const m = MAP.get(p);
  if (!m) return "-";
  return m.adc == null ? m.pad : `${m.pad} (ADC0 ch${m.adc})`;
}
export const HPM_PIN_IDS = [...MAP.keys()].sort((a, b) => a - b);
