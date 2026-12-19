# Soul HE 2.15.11
Soul HE 2.15.11 for Windows: one .exe, nothing to install. Everything in 2.15.10, plus Soul AT32 files 1.10.1:

**Finding the lights' power by itself:** many keyboards switch their lights' power on with one pin. "Find the lights" now checks every free pin for that switch on its own, without asking, by watching whether the lights' wire wakes up. It asks once before switching a pin on firmly. Then it lights the keyboard and asks if you see it.

**Steadier lighting:** the keyboard waits for the lights' power to settle before sending colours, and keeps sending them for a moment, so lights that start slowly still come on.

**A second way to send colours:** if the lights stay dark with the usual sender, Soul tries a slower, simpler one, and remembers whichever works.

**Clearer lights report:** every pin checked, what the lights' wire did, and which sender lit the lights.

Tried on pretend boards and the real firmware in an emulator. Details: `source/docs/CHANGES-2.15.md`.

sha256: `87af30efabd8646ecb8f838dbf864fe52e56756e1daa9a74339c2fec8f85a3da`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
