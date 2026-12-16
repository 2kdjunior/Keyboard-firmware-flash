# Soul HE 2.15.10
Soul HE 2.15.10 for Windows: one .exe, nothing to install. Everything in 2.15.9, plus Soul AT32 files 1.10:

**Lights on Soul AT32 boards (RongYuan and MadLions V2):** a new "Find the lights" step finds the lights' wire, then lights one light at a time and you press the key under it. After that the Lighting page works.

**Key Print reads back what you recorded:** keys that don't sit exactly at zero, and sensor noise, no longer spoil the recording. Record a new print after updating.

**No more keys holding by themselves:** the chip's reading of one key could leak a little into the next key's reading, and very sensitive settings turned that into held keys. Each reading now starts clean, and a key's own noise counts as rest.

**Settings stay with their keyboard:** the program tells your keyboards apart by the chip's own ID. Nothing saved for one keyboard is put on another.

**Polling rate:** on high-speed boards you can now pick 8000, 4000, 2000 or 1000 Hz. The page also shows how often the keyboard really reads its keys.

Tried on pretend boards and the real firmware in an emulator. Details: `source/docs/CHANGES-2.15.md`.

sha256: `955ef701d08ae3b739ab7fe4300665c50b7ddfa458a7facd18c0ee17275e8b4f`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
