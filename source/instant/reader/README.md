# Soul Instant 68 reader (STM32G431RBT6)

One program for all three readers. It reads 23 sensors every 7.06 us and streams them as `../common/instant_frame.h`. No settings.
**Never run on a real chip yet.** Checked on a PC only (below).

- `make` builds `reader.bin` and `reader_image.h` (the talker carries it). `make test` runs the checks (needs `pip install unicorn`).
- Change anything here: raise `INSTANT_READER_BUILD` in `../common/instant_reader_build.h`, or the talker will not replace the old program.
- At flash address 0x080001D8: `"SIR1"`, build number, length.

| | |
| --- | --- |
| Clock | internal 16 MHz oscillator to 170 MHz, boost mode, 4 wait states |
| ADCs | ADC1 + ADC2 together, 42.5 MHz, 12.5 clocks sampling, 12 steps (`reader_scan.h`), DMA, against the VREF+ leg |
| Wire | SPI1: CS leg 51 (PA15), clock leg 56 (PB3), data leg 58 (PB5). Mode 0, 21.25 MHz, one frame a lap. CS is high for at least 0.25 us and low 0.12 us before the first clock |
| Left alone | legs 49/50 (debug wires), 52 (shared serial wire, high impedance), 53, 55 |

A change of 2 steps or less (about 0.005 mm) counts as noise and waits for the key's turn, at most 12 frames (85 us). Anything larger goes out in the next frame, the largest four first.

When something fails: a lost ADC reading restarts the ADCs (about 0.13 ms of silence, no wrong reading goes out). A hang or a fault restarts the chip (watchdog 10 ms).
The three readers share the reset wire and a restarting STM32G4 pulls it low, so one restarting reader restarts the other two. After 9 restarts in a row it stays silent until the talker resets it or the power goes off.

Checks: `tests/test_pick.c` (the choice of keys, against the plain encoder and decoder) and `tests/test_chip.py` (the real `reader.bin` in a model of the chip that
stops on settings the manual forbids: clocks, wait states, ADC order and waits, DMA set-up, CS inside a frame, debug access switched off).
