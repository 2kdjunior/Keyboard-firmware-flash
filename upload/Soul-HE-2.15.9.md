# Soul HE 2.15.9
Soul HE 2.15.9 for Windows: one .exe, nothing to install. Everything in 2.15.8, plus Soul AT32 files 1.9.1:

**Port C fixed:** Soul AT32 never switched on one of the chip's pin groups (PC0-PC13), so those pins read 0 and ignored every setting. On the Attack Shark X68 HE those are most likely the switches that power the upper rows of keys.

**Boards that power one row of keys at a time:** some boards have no multiplexer chips. They switch the power to one row of sensors at a time and read every column. The key finder now spots this and scans one row at a time, and never holds a row on.

**Steadier checks:** the chip's reading of an input can carry over a little from the input read just before it. Checks now wait and throw away the first readings, so steady pins are no longer refused as busy and real sensors are no longer dropped.

**Finder report (4):** shows the exact readings behind every refusal and the finder's own notes.

Tried on pretend boards only. Details: `source/docs/CHANGES-2.15.md`.

sha256: `014941e5ba2074ccc419a89d392ebedf44398f2aa8236c40fef03b4b802ac3ba`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
