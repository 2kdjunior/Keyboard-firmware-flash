# Soul HE 2.15.8
Soul HE 2.15.8 for Windows: one .exe, nothing to install. Everything in 2.15.7, plus Soul AT32 files 1.9:

**More select pins the finder can use:** on boards where only one row of keys shows up, the pins that pick the other rows can sit on pins that can also read voltages. The finder skipped those before. With your OK, it now tries them after checking each one: it must sit quietly near ground or the supply, follow a one-millionth-of-a-second test both ways, and read the right voltage while driven. Pins that move by themselves, because another chip drives them, are never used.

**Finder report: drive survey.** With your OK, the report drives each held pin for a moment and notes which sensor inputs move. It then asks you to hold Esc, Q, A and Z in turn and finds which pins bring each key into view.

Tried on pretend boards only. Details: `source/docs/CHANGES-2.15.md`.

sha256: `bda855eafceceb746a9250d1a46dee0a3a31334f11e9188e2ed268b4a3ae452a`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
