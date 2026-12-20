Soul HE 2.17.1: fix for 8000 Hz on the MAD68 HE

## What's fixed

- **MAD68 HE at 8000 Hz:** with 8000 Hz on, every key could read about 1.7 mm deep with nothing touching it. The keyboard measures where each key rests when it powers on, and the 8000 Hz part of the chip only switches on after that, shifting every sensor a little. Now the keyboard measures the resting points again one second after your PC sets it up at 8000 Hz. Keep your hands off the keys for the first couple of seconds after plugging in.
- At 1000 Hz nothing changes.

If keys ever read deep with nothing touching them, press Recalibrate on the Keyboard page with your hands off the board, or set the polling rate back to 1000 Hz.

Everything else is as in 2.17.0 (firmware 2.10, Soul AT32 1.11.0). Not tried on a real keyboard yet.

## Files

- `Soul-HE-2.17.1.exe` sha256: `43b9bb98e3e3121c576a126652462c663402f9e0f6bb2a152bcfa03093d3295c`
- `firmware/Soul68HE-v2.10.bin` (MadLions web updater) sha256: `f63acc09d47e796cac0042e0256a4fb121e9be616b2702b91bd5089db95d3ac8`
