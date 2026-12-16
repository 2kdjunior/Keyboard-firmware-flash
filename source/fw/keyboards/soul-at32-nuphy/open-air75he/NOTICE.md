# Wiring data from open-air75he

`keymap.json` in this folder is copied unchanged from
**open-air75he** by androettop, <https://github.com/androettop/open-air75he>,
file `firmware/keymap.json`, commit `53a5af82ccb6f9288bfa025131cb36350b6a3455`
(2026-12-15). open-air75he is licensed GPL-3.0-or-later, the same licence as
Soul, so it is used here under those terms.

It maps each of the 84 keys of the NuPhy Air75 HE (ANSI) to the external ADC
(0 = SPI1, 1 = SPI3), the analog multiplexer position (0..7) and the ADC
channel (0..15) where its Hall sensor is read, with the rest level and the
full-press change open-air75he measured on its author's board.

The rest of the hardware facts Soul relies on (SPI and pin set-up, the
ADS795x command word and its 2-frame latency, the NuPhy bootloader's boot
rules and update protocol, the armed-boot dead-man switch) also come from
open-air75he: `firmware/src/sensors.rs`, `firmware/src/safety.rs`,
`firmware/src/clock.rs`, `firmware/src/usb_at32.rs`, `docs/BOOTLOADER.md`,
`docs/TECHNICAL.md`. Soul's C code is a new implementation of those facts,
not a copy of that Rust code.

`tools/gen_nuphy_air75he.py` turns this file into the build's
`keyboard.json` (layout and keymap) and `nuphy_wiring.h` (the scan table).
