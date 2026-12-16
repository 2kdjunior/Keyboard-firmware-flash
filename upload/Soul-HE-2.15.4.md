# Soul HE 2.15.4
Soul HE 2.15.4 for Windows: one .exe, nothing to install. Everything in 2.15.3, plus Soul AT32 files 1.7:

**The key finder switches the sensors on:** some RongYuan boards (Attack Shark X68 HE) power their sensors, multiplexer and column counter from a supply that a chip pin switches on. Soul never switched it on, so every sensor read near zero. The finder now looks for that switch first, using weak pulls only, and keeps it on. Soul AT32 may now also use pins PF4 to PF7.

**Finder report:** every pin is now tried both ways, not only the free ones.

Tried on pretend boards only, not yet on a real keyboard. Details: `source/docs/CHANGES-2.15.md`.

sha256: `0d2a9c5e2bd2185bdac0b33727ad4367dca5e28478bbf54d090d9ff9e9d7bcb4`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
