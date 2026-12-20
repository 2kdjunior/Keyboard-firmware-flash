Soul HE 2.17.2: fix for keys reading half pressed at rest (MAD68 HE)

## What's fixed

- **MAD68 HE:** on 2.10 every key could read about 1.7 mm deep with nothing touching the keyboard (the bottom two rows at 1000 Hz, every key at 8000 Hz), and Recalibrate did not help. 2.10 had added a correction for every sensor moving together and a new way to find each key's resting point; on a real board the two crept together and got stuck. Both are off on the MAD68 now: the resting point works as in 2.09, which ran well. Live learning, the Fn keys and the rest of 2.10 stay.
- **Attack Shark X68 HE and other RongYuan / MadLions V2 boards (Soul AT32 1.11.0):** the new resting point is off there too.
- 8000 Hz on the MAD68 also measures the resting points again one second after your PC sets the keyboard up (from 2.17.1).

After updating, keep your hands off the keys while it plugs in, then check Test keys: every key should read 0.00.

## Files

- `Soul-HE-2.17.2.exe` sha256: `42a9b5d1f3668a87c5d445155e2d99efae142326a64bcb02472c24ef96591774`
- `firmware/Soul68HE-v2.10.bin` (MadLions web updater) sha256: `6af9abb6ffdd44c5e610bcd1a8bd254084934243c0f164a85dd8eb7a7ea2e2cf`
