# Soul HE 2.15.6
Soul HE 2.15.6 for Windows: one .exe, nothing to install. Everything in 2.15.5, plus Soul AT32 files 1.8:

**The key finder can drive select pins held by resistors:** on some RongYuan boards (Attack Shark X68 HE) the pins that choose which key is read are held down too firmly for the finder's gentle test. When the gentle run finds fewer key places than the keyboard has keys, Soul HE asks before going further. If you say yes, it drives each candidate pin for about a millionth of a second and checks that it follows. A pin another chip holds fails that check and is left alone. A wiring that uses such pins is checked the same way at every start.

**Steadier finder:** a pin that only shifts every sensor by the same amount is no longer taken for a key-select pin. The finder also starts with nothing held, so the sensor power switch is found again on every run.

Tried on pretend boards only, not yet on a real keyboard. Details: `source/docs/CHANGES-2.15.md`.

sha256: `ca73e74c79798c9abc5d47a196a3a59ab70037c84dd2c8d488e3be9722bc5040`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
